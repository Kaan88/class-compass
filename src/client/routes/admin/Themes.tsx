/**
 * Admin → Themes (S14g, D-158): the school's theme catalogue, theme package import with a validation
 * report and a live preview, export of any theme, and enable / disable / delete of imported themes.
 *
 * Import: choose a file or paste the JSON → Check package (the server's report, the same validator the
 * server stores with) → Preview (built on this page from the checked package, under a preview key, so
 * the live theme never changes) → Save as draft → Enable. A package with errors cannot be saved; fix
 * the file (or the text here) and check again. Nothing on this page runs CSS or markup from a package:
 * colours, presets and numbers become tokens, and every picture is the base theme's.
 */
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useNavigate, useSearch } from '@tanstack/react-router';
import { lazy, Suspense, useEffect, useId, useRef, useState, useSyncExternalStore, type ReactNode } from 'react';
import * as Th from '../../../shared/contracts/themes.ts';
import { listThemeBuilds, resumeThemeBuild } from '../../../shared/contracts/themeBuilds.ts';
import { reasonOf } from '../../lib/errors.ts';
import { CopyThemeButton } from '../../modules/themeDesign/CopyThemeButton.tsx';
import type { MessageKey } from '../../../shared/i18n/index.ts';
import '../../../shared/i18n/areas/theming.ts';
import { pickText, translate } from '../../../shared/i18n/index.ts';
import { OPTION_NAMES } from '../../../shared/avatars.ts';
import { DEFAULT_THEME, isThemeKey } from '../../../shared/themes.ts';
import { AA, CONTRAST_PAIRS, pairContrast } from '../../../shared/themePackage/contrast.ts';
import { PACKAGE_LIMITS } from '../../../shared/themePackage/limits.ts';
import { BUNDLE_LIMITS } from '../../../shared/themePackage/bundle.ts';
import { DECO_LEVELS, drawsAt, PICTURE_SLOTS, SLOTS, type DecoLevel } from '../../../shared/themePackage/slots.ts';
import { ApiError, call, upload, urlFor } from '../../lib/api.ts';
import { errorText } from '../../lib/errors.ts';
import { getDisplay } from '../../lib/display.ts';
import { useI18n } from '../../lib/i18n.tsx';
import { showToast } from '../../lib/toast.ts';
import { isTrustedPictureUrl } from '../../themes/css.ts';
import { useRun } from '../../lib/useRun.ts';
import { CelebrationPreview } from '../../themes/Celebration.tsx';
import { AVAILABLE_THEMES_KEY, packageFromDefinition, previewKey, registerThemePackage } from '../../themes/custom.tsx';
import { DecoLevelScope, motionMode, playThemeSound, slotPicture, useDecoLevel, useTheme, THEME_LIST, ThemeProvider, themeOf, useThemeLabels } from '../../themes/index.tsx';
import { ThemeAmbient, type AmbientMode } from '../../themes/Ambient.tsx';
import { ThemeScene, useScenePicture } from '../../themes/Scene.tsx';
import { OutlineFrame, useOutline } from '../../ui/OutlineFrame.tsx';
import { customThemesVersion, getCustomTheme, removeCustomTheme, subscribeCustomThemes } from '../../themes/registry.ts';
import { ILLUSTRATIONS, MASCOT_POSES, SOUND_EVENTS, type ThemeDefinition } from '../../themes/types.ts';
import { Button } from '../../ui/Button.tsx';
import { FilePick } from '../../ui/FilePick.tsx';
import { ConfirmDestructive, DialogActions, Modal } from '../../ui/Dialog.tsx';
import { Alert } from '../../ui/Feedback.tsx';
import { Select, TextArea } from '../../ui/Fields.tsx';
import { IconCheck, IconFile, IconPlay, IconTrash, IconUpload } from '../../ui/icons.tsx';
import { DataTable } from '../../ui/Layout.tsx';
import { Mascot, ThemeBackdrop, ThemeIllustration } from '../../ui/Mascot.tsx';
import { Avatar, CounterBar, StudentCard, StudentGrid } from '../../ui/Students.tsx';
import { ThemePreview } from '../../ui/ThemePreview.tsx';
import StudentStrip from '../../student/StudentStrip.tsx';
import { ADMIN } from './Admin.tsx';
import './themeCatalogue.css';

const THEMES_KEY = [...ADMIN, 'themes'];
type Summary = Th.CustomThemeSummary;
type Report = Th.ThemeReportDto;
type Issue = Report['errors'][number];

/** Fictional sample students for the previews only. */
const SAMPLE = [
  { id: 'sample-theme-1', fullName: 'Ada Yıldız', weeklyCount: 0 },
  { id: 'sample-theme-2', fullName: 'Deniz Kaya', weeklyCount: 2 },
  { id: 'sample-theme-3', fullName: 'Elif Demir', weeklyCount: 4 },
  { id: 'sample-theme-4', fullName: 'Can Aydın', weeklyCount: 6 },
] as const;
const levelOf = (n: number) => (n >= 6 ? 3 : n >= 4 ? 2 : n >= 2 ? 1 : 0) as 0 | 1 | 2 | 3;

/** Saves a text as a file on this device (export). */
function download(fileName: string, text: string) {
  const url = URL.createObjectURL(new Blob([text], { type: 'application/json' }));
  const a = document.createElement('a');
  a.href = url;
  a.download = fileName;
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

const json = (pkg: unknown) => `${JSON.stringify(pkg, null, 2)}\n`;

function useCustomThemesVersion() {
  return useSyncExternalStore(subscribeCustomThemes, customThemesVersion, customThemesVersion);
}

/** One issue of the report in words (translated by code; technical details as they are). */
export function IssueText({ issue }: { issue: Issue }) {
  const { t } = useI18n();
  const p = issue.params ?? {};
  const str = (k: string) => String(p[k] ?? '');
  let text: string;
  switch (issue.code) {
    case 'SOUND':
      text = t('themes.issue.SOUND', {
        event: t(`sound.${str('event')}` as MessageKey),
        problem: t(`themes.soundKind.${str('kind')}` as MessageKey),
        value: str('value'),
        limit: str('limit'),
      });
      break;
    case 'CONTRAST': {
      // Avatar faces (D-173): neither the ink nor its rim reads on a body; the tokens stay as they are.
      // Avatar initials: the circles are named in the admin's language (big or small, and the hue).
      const size = str('avatarSize');
      const bg =
        size === 'big' || size === 'small'
          ? t(size === 'big' ? 'themes.avatarBg.big' : 'themes.avatarBg.small', { hue: str('hue') })
          : size === 'all'
            ? t('themes.avatarBg.all')
            : str('bg') === 'celebration-scrim'
              ? // Not a colour of the package: said in words, with the colour it is made from (S58a).
                t('themes.scrimBg')
              : str('bg');
      text = p.or
        ? t('themes.issue.CONTRAST_EITHER', { fg: str('fg'), or: str('or'), bg, ratio: str('ratio'), min: str('min') })
        : t('themes.issue.CONTRAST', { fg: str('fg'), bg, ratio: str('ratio'), min: str('min') });
      break;
    }
    case 'TOO_LARGE':
      text = t('themes.issue.TOO_LARGE', { bytes: str('bytes'), limit: str('limit') });
      break;
    case 'BUNDLE':
      text = t(`themes.bundle.reason.${str('reason')}` as MessageKey);
      break;
    case 'SCHEMA':
      text = p.detail ? t('themes.issue.SCHEMA', { detail: str('detail') }) : t('themes.bundle.manifestField');
      break;
    case 'KEY_BUILTIN':
      text = t('themes.issue.KEY_BUILTIN', { key: str('key') });
      break;
    case 'BASE_REMOVED':
      text = p.base ? t('themes.issue.BASE_REMOVED', { base: str('base'), keys: str('keys') }) : t('themes.bundle.manifestBase');
      break;
    case 'HUE':
      text = p.grey ? t('themes.issue.HUE_GREY', { a: str('a'), b: str('b') }) : t('themes.issue.HUE', { a: str('a'), b: str('b'), degrees: str('degrees'), min: str('min') });
      break;
    case 'BUILD_GROUND_LEFT_OUT':
      text = t('themes.issue.BUILD_GROUND_LEFT_OUT', { slot: t(`themes.build.picture.${str('slot')}` as MessageKey) });
      break;
    case 'TILE_LEFT_OUT': {
      const tile = str('tile');
      text = t(tile === 'texture' ? 'themes.issue.TILE_LEFT_OUT_TEXTURE' : tile === 'topBand' ? 'themes.issue.TILE_LEFT_OUT_BAND' : 'themes.issue.TILE_LEFT_OUT', { base: str('base') });
      break;
    }
    default:
      text = t(`themes.issue.${issue.code}` as MessageKey);
  }
  return (
    <>
      {text}
      {issue.path ? (
        <>
          {' '}
          <span className="cc-muted">{t('themes.report.path', { path: issue.path })}</span>
        </>
      ) : null}
    </>
  );
}

export function ReportView({ report, build = false }: { report: Report; build?: boolean }) {
  const { t } = useI18n();
  const titleId = useId();
  return (
    <section className="cc-card cc-stack" aria-labelledby={titleId} data-testid="theme-report">
      <h3 className="cc-h3" id={titleId}>
        {t('themes.report.heading')}
      </h3>
      {report.ok ? <Alert kind="success">{t(build ? 'themes.build.savedDraft' : 'themes.report.ok')}</Alert> : <Alert kind="danger">{t(build ? 'themes.build.saveProblems' : 'themes.report.errors', { count: report.errors.length })}</Alert>}
      {report.errors.length ? (
        <ul className="cc-theme-issues" data-testid="theme-report-errors">
          {report.errors.map((e, i) => (
            <li key={i} data-code={e.code}>
              <IssueText issue={e} />
            </li>
          ))}
        </ul>
      ) : null}
      {report.warnings.length ? (
        <>
          <h4 className="cc-h3">{t('themes.report.warnings')}</h4>
          <ul className="cc-theme-issues" data-testid="theme-report-warnings">
            {report.warnings.map((e, i) => (
              <li key={i} data-code={e.code}>
                <IssueText issue={e} />
              </li>
            ))}
          </ul>
        </>
      ) : null}
    </section>
  );
}

/**
 * The classroom board in miniature: the theme's scene, tile pattern and ambient animation behind a
 * framed box with the class bar, four framed student cards and buttons (S17a, D-166). `motion` is the
 * preview's own Motion on/off: the class switch and reduced motion still apply in the classroom.
 */
export function ClassroomSample({ motion }: { motion: AmbientMode }) {
  const { t } = useI18n();
  const framed = useOutline() !== null;
  const picture = useScenePicture() !== null;
  return (
    <div className="cc-theme-sample cc-stack" data-testid="theme-sample-classroom" data-scene={picture ? '' : undefined}>
      <ThemeScene contained />
      <ThemeBackdrop />
      <ThemeAmbient contained motion={motion} />
      <div className="cc-row cc-theme-sample__scrim" data-cc-solid="">
        <strong className="cc-theme-sample__title">{t('themes.preview.className')}</strong>
      </div>
      <div className="cc-lesson-box cc-theme-sample__box" data-box="routine" data-cc-framed={framed ? '' : undefined}>
        <OutlineFrame boxKey="routine" />
        <div className="cc-card cc-stack cc-theme-sample__card" data-cc-solid="">
          <strong>{t('themes.preview.sampleRoutine')}</strong>
          <CounterBar value={4} max={10} label={t('catalog.sampleCounter')} pieces />
        </div>
      </div>
      <StudentGrid count={SAMPLE.length} label={t('themes.engine.box.core.students')}>
        {SAMPLE.map((s) => (
          <StudentCard key={s.id} student={s} weeklyCount={s.weeklyCount} level={levelOf(s.weeklyCount)} onAdd={() => undefined} />
        ))}
      </StudentGrid>
      <div className="cc-row">
        <Button variant="primary">{t('catalog.samplePrimary')}</Button>
        <Button>{t('catalog.sampleSecondary')}</Button>
      </div>
    </div>
  );
}

/** A student's home page in miniature: greeting, mascot and tiles. */
function StudentSample() {
  const { t } = useI18n();
  const theme = useTheme(), level = useDecoLevel();
  const scene = slotPicture(theme, 'scene.strip', level), mascot = Boolean(slotPicture(theme, 'mascot.idle', level === 'full' ? level : 'calm'));
  const tiles: MessageKey[] = ['themes.preview.tile.goals', 'themes.preview.tile.work', 'themes.preview.tile.achievements', 'themes.preview.tile.avatar'];
  return (
    <div className="cc-theme-sample cc-stack" data-testid="theme-sample-student">
      {scene || mascot ? <StudentStrip scene={scene} mascot={mascot} /> : null}
      <div className="cc-row">
        <Avatar name={SAMPLE[0].fullName} id={SAMPLE[0].id} size="lg" />
        <strong className="cc-theme-sample__title">{t('themes.preview.hello', { name: 'Ada' })}</strong>
        {level !== 'calm' ? <Mascot size={56} pose="cheer" /> : null}
      </div>
      <div className="cc-theme-sample__tiles">
        {tiles.map((k) => (
          <span key={k} className="cc-menu-tile">
            {t(k)}
          </span>
        ))}
      </div>
    </div>
  );
}

/** The Super Speakers board podium in miniature. */
function BoardSample() {
  const { t } = useI18n();
  const places = [
    { place: 1, s: SAMPLE[0], points: 18 },
    { place: 2, s: SAMPLE[1], points: 14 },
    { place: 3, s: SAMPLE[2], points: 11 },
  ];
  const picture = useScenePicture() !== null;
  return (
    <div className="cc-theme-sample cc-stack" data-testid="theme-sample-board" data-scene={picture ? '' : undefined}>
      <ThemeScene contained />
      <ThemeBackdrop />
      <strong className="cc-theme-sample__title cc-theme-sample__scrim">{t('module.superSpeakers')}</strong>
      <ol className="cc-theme-podium">
        {places.map(({ place, s, points }) => (
          <li key={place} className="cc-theme-podium__place" data-place={place}>
            <Avatar name={s.fullName} id={s.id} size="md" />
            <span className="cc-theme-sample__scrim">{s.fullName}</span>
            <span className="cc-theme-podium__step">
              <strong>{t('themes.preview.place', { place })}</strong>
              <span>{t('themes.preview.points', { points })}</span>
            </span>
          </li>
        ))}
      </ol>
    </div>
  );
}

function ContrastTable({ def }: { def: ThemeDefinition }) {
  const { t } = useI18n();
  const rows = CONTRAST_PAIRS.map((p) => ({ ...p, ratio: Math.round(pairContrast(def.colors[p.fg], def.colors[p.bg]) * 100) / 100 }));
  return (
    <DataTable
      stack
      caption={t('themes.preview.contrast')}
      emptyText={t('themes.preview.contrast')}
      rowKey={(r) => `${r.fg}-${r.bg}`}
      rows={rows}
      columns={[
        {
          key: 'sample',
          header: t('themes.contrast.sample'),
          stackRole: 'title',
          // Text pairs show sample text; 3:1 pairs are UI parts (borders, icons, bars), shown as a bar.
          render: (r) =>
            r.min >= AA ? (
              <span className="cc-theme-contrast__sample" style={{ color: `var(--cc-${r.fg})`, background: `var(--cc-${r.bg})` }}>
                {t('themes.contrast.aa')}
              </span>
            ) : (
              <span className="cc-theme-contrast__sample" style={{ background: `var(--cc-${r.bg})` }} aria-hidden="true">
                <span className="cc-theme-contrast__bar" style={{ background: `var(--cc-${r.fg})` }} />
              </span>
            ),
        },
        { key: 'pair', header: t('themes.contrast.pair'), render: (r) => <code>{`${r.fg} / ${r.bg}`}</code> },
        { key: 'ratio', header: t('themes.contrast.ratio'), render: (r) => `${r.ratio}:1`, sortValue: (r) => r.ratio },
        { key: 'min', header: t('themes.contrast.needs'), render: (r) => `${r.min}:1` },
        {
          key: 'ok',
          header: t('themes.contrast.result'),
          render: (r) => (r.ratio >= r.min ? <span className="cc-theme-contrast__ok">✓ {t('themes.contrast.pass')}</span> : <strong className="cc-theme-contrast__fail">⚠ {t('themes.contrast.fail')}</strong>),
        },
      ]}
    />
  );
}

/** One block of the engine summary: a heading and a list of terms (S17a). */
function Facts({ id, title, rows }: { id: string; title: string; rows: Array<[string, ReactNode]> }) {
  const headingId = useId();
  return (
    <section className="cc-card cc-stack cc-theme-engine__block" aria-labelledby={headingId} data-testid={`theme-engine-${id}`}>
      <h5 className="cc-h3" id={headingId}>
        {title}
      </h5>
      <dl className="cc-theme-engine__facts">
        {rows.map(([term, value]) => (
          <div key={term} className="cc-theme-engine__fact">
            <dt className="cc-muted">{term}</dt>
            <dd>{value}</dd>
          </div>
        ))}
      </dl>
    </section>
  );
}

/**
 * What the theme asks of the engine (S17a, S58a): its decoration level and whose pictures it shows, its frame, its
 * background animation and its sets. Only what is drawn at that level: at Calm there is no frame and no animation.
 */
function EngineBlocks({ def, mascot }: { def: ThemeDefinition; mascot: string }) {
  const { t, locale } = useI18n();
  const none = t('themes.engine.none');
  const { level, sets } = def;
  const list = (items: string[]) => (items.length ? items.join(', ') : none);
  const { trim = null, trimOn = [], cornerAccent = null, edge } = (drawsAt('balanced', level) ? def.outline : undefined) ?? {};
  const on = (what: string, places: string[]) => (places.length ? `${what} (${places.join(', ')})` : none);
  const boxes = (keys: NonNullable<ThemeDefinition['outline']>['trimOn']) => keys.map((b) => t(`themes.engine.box.${b}`));
  const drifts = Boolean(def.pictures['ambient.sprites']?.length) && drawsAt(SLOTS['ambient.sprites'].level, level);
  const pictureUrls = Object.values(def.pictures).flatMap((value) => value ?? []);
  const own = def.custom ? pictureUrls.filter((url) => def.custom?.buildPictures?.has(url) ||
    url.startsWith('/theme-assets/') || url.startsWith('/api/admin/themes/')).length : 0;
  const baseLabel = t(def.custom ? themeOf(def.custom.base).labelKey : def.labelKey);
  const pictureLabel = own ? t('themes.engine.picturesOwn', { count: pictureUrls.length - own }) : pictureUrls.length ? baseLabel : none;
  return (
    <div className="cc-theme-engine">
      <Facts
        id="scene"
        title={t('themes.engine.scene')}
        rows={[
          [t('theming.level'), t(`theming.level.${level}`)],
          [t('themes.engine.pictures'), pictureLabel],
        ]}
      />
      <Facts
        id="frame"
        title={t('themes.engine.frame')}
        rows={
          edge
            ? [
                [t('themes.engine.frame.edge'), t(`theming.outline.edge.${edge}`)],
                [t('themes.engine.frame.trim'), trim && trim.preset !== 'none' ? on(t(`theming.outline.trim.${trim.preset}`), boxes(trimOn)) : none],
                [t('themes.engine.frame.corners'), cornerAccent ? on(t('theming.slot.cornerAccent'), [...boxes(cornerAccent.boxes), ...(cornerAccent.dialogs.length ? [t('themes.engine.surface.dialogs')] : [])]) : none],
              ]
            : [[t('themes.engine.frame.edge'), none]]
        }
      />
      <Facts id="ambient" title={t('themes.engine.ambient')} rows={[[t('themes.engine.ambient.preset'), drifts ? t('theming.slot.ambient') : none]]} />
      <Facts
        id="sets"
        title={t('themes.engine.sets')}
        rows={[
          [t('themes.engine.sets.achievementFrame'), t(`themes.engine.achievementFrame.${sets?.achievementFrame ?? 'classic'}`)],
          [t('themes.engine.sets.families'), list((sets?.avatarFamiliesFirst ?? []).map((f) => pickText(OPTION_NAMES[`family.${f}`] ?? { en: f, tr: f }, locale)))],
          [t('themes.engine.sets.mascot'), t('themes.engine.sets.mascotValue', { mascot })],
        ]}
      />
    </div>
  );
}

/**
 * Every preview of one theme: classroom, student home, board, mascot and art, celebration, sounds, contrast.
 * `focusOnOpen` (S56h, D-351: opened from a theme approval email or notice) scrolls the preview into view and
 * moves keyboard focus to its heading; `actions` sit beside the heading (the draft's Enable and Delete).
 */
export function ThemePackagePreview({
  themeKey,
  onClose,
  focusOnOpen = false,
  focusRequest = 0,
  revisionLabel,
  actions,
}: {
  themeKey: string;
  onClose?: () => void;
  focusOnOpen?: boolean;
  /** A new number puts the focus back on the heading (after a decision button the preview showed has gone). */
  focusRequest?: number;
  revisionLabel?: string | undefined;
  actions?: ReactNode;
}) {
  const { t } = useI18n();
  useCustomThemesVersion();
  const def = themeOf(themeKey);
  const labels = useThemeLabels(def);
  const heading = useRef<HTMLHeadingElement>(null);
  useEffect(() => {
    const h = heading.current;
    if (!focusOnOpen || !h) return;
    h.focus({ preventScroll: true });
    h.closest('section')?.scrollIntoView?.({ block: 'start' });
  }, [focusOnOpen, themeKey]);
  // Only a new request moves the focus: a preview opened later starts from the page's current count and stays put.
  const focusSeen = useRef(focusRequest);
  useEffect(() => {
    if (focusRequest === focusSeen.current) return;
    focusSeen.current = focusRequest;
    heading.current?.focus({ preventScroll: true });
  }, [focusRequest]);
  const [celebrate, setCelebrate] = useState(0);
  const [level, setLevel] = useState<DecoLevel | null>(null);
  const at = level ?? def.level;
  // The preview's own Motion on/off (S17a): starts like this device (off with reduced motion).
  const [motion, setMotion] = useState<AmbientMode>(() => (motionMode(getDisplay()) === 'full' ? 'full' : 'still'));
  const previewId = useId();
  const section = (id: string, title: string, children: ReactNode) => (
    <section className="cc-stack" aria-labelledby={`${previewId}-${id}`}>
      <h4 className="cc-h3" id={`${previewId}-${id}`}>
        {title}
      </h4>
      {children}
    </section>
  );
  return (
    <section className="cc-card cc-stack" aria-labelledby={previewId} data-testid="theme-package-preview">
      <div className="cc-row cc-theme-preview-head">
        <h3 className="cc-h3" id={previewId} ref={heading} tabIndex={-1}>
          {t('themes.preview.heading', { name: labels.name })}
        </h3>
        {actions}
        {onClose ? <Button onPress={onClose}>{t('themes.preview.close')}</Button> : null}
      </div>
      {revisionLabel ? <p className="cc-muted">{revisionLabel}</p> : null}
      <p className="cc-muted">{labels.description}</p>
      <div className="cc-row" role="group" aria-label={t('theming.level')}>
        {DECO_LEVELS.map((l) => <Button key={l} variant={l === at ? 'primary' : 'secondary'} aria-pressed={l === at} onPress={() => setLevel(l)}>{t(`theming.level.${l}`)}</Button>)}
      </div>
      <div className="cc-row cc-theme-motion" role="group" aria-label={t('themes.preview.motion')} data-testid="theme-preview-motion">
        <Button variant={motion === 'full' ? 'primary' : 'secondary'} aria-pressed={motion === 'full'} onPress={() => setMotion('full')}>
          {t('themes.preview.motionOn')}
        </Button>
        <Button variant={motion === 'still' ? 'primary' : 'secondary'} aria-pressed={motion === 'still'} onPress={() => setMotion('still')}>
          {t('themes.preview.motionOff')}
        </Button>
      </div>
      <p className="cc-muted" aria-live="polite">
        {t(motion === 'full' ? 'themes.preview.motionNoteOn' : 'themes.preview.motionNoteOff')}
      </p>
      <DecoLevelScope.Provider value={{ preview: at }}>
      <ThemeProvider theme={def.key} className="cc-theme-preview-area cc-stack" testId={`theme-preview-area-${def.key}`}>
        <div className="cc-theme-preview-grid">
          {section('class-board', t('themes.preview.classroom'), <ClassroomSample motion={motion} />)}
          {section('student', t('themes.preview.student'), <StudentSample />)}
          {section('board', t('themes.preview.board'), <BoardSample />)}
          {section('celebration', t('themes.preview.celebration'), (
            <>
              <CelebrationPreview key={def.key} play={celebrate} />
              <Button onPress={() => setCelebrate((n) => n + 1)}>
                <IconPlay />
                {t('themes.preview.playCelebration')}
              </Button>
            </>
          ))}
        </div>
        {section('engine', t('themes.engine.heading'), <EngineBlocks def={{ ...def, level: at }} mascot={labels.mascot} />)}
        {section('mascot', t('themes.preview.mascot', { mascot: labels.mascot }), (
          <div className="cc-row">
            {MASCOT_POSES.map((pose) => (
              <figure key={pose} className="cc-catalog-figure">
                <Mascot size={84} pose={pose} lazy />
                <figcaption>{t(`catalog.pose.${pose}`)}</figcaption>
              </figure>
            ))}
            {ILLUSTRATIONS.map((name) => (
              <figure key={name} className="cc-catalog-figure">
                <ThemeIllustration name={name} width={150} />
                <figcaption>{t(`catalog.illustration.${name}`)}</figcaption>
              </figure>
            ))}
          </div>
        ))}
        {def.custom?.status === 'preview' && PICTURE_SLOTS.some((slot) => {
          const url = def.pictures[slot];
          return (typeof url === 'string' ? [url] : url ?? []).some((picture) => picture.startsWith('/api/admin/themes/'));
        }) ? section('uploaded-pictures', t('themes.bundle.pictures'), (
          <div className="cc-row">
            {PICTURE_SLOTS.flatMap((slot) => {
              const value = def.pictures[slot];
              return (typeof value === 'string' ? [value] : value ?? []).flatMap((url, i) =>
                url.startsWith('/api/admin/themes/') && isTrustedPictureUrl(url) ? (
                  <figure key={`${slot}.${i}`} className="cc-catalog-figure">
                    <img alt="" aria-hidden="true" decoding="async" loading="lazy" width={160} src={url} style={{ pointerEvents: 'none' }} />
                    <figcaption><code>{slot}</code></figcaption>
                  </figure>
                ) : []);
            })}
          </div>
        )) : null}
        {section('sounds', t('themes.preview.sounds'), (
          def.sounds ? (
            <>
              {/* S17b (D-168): the instrument style; every button below plays in it. */}
              <p className="cc-muted" data-testid="theme-sound-style">
                {t('themes.preview.soundStyle', { style: t(`themes.soundStyle.${def.soundParams?.style ?? 'tones'}`) })}
              </p>
              <div className="cc-row">
                {SOUND_EVENTS.map((e) => (
                  <Button key={e} size="small" onPress={() => playThemeSound(getDisplay(), def, e)}>
                    {t(`sound.${e}`)}
                  </Button>
                ))}
              </div>
            </>
          ) : (
            <p className="cc-muted">{t('themes.issue.SILENT')}</p>
          )
        ))}
        {section('contrast', t('themes.preview.contrast'), <ContrastTable def={def} />)}
      </ThemeProvider>
      </DecoLevelScope.Provider>
    </section>
  );
}

function StatusWord({ status }: { status: Th.CustomThemeStatus }) {
  const { t } = useI18n();
  return (
    <span className="cc-theme-status" data-status={status}>
      {status === 'enabled' ? <IconCheck /> : null}
      {t(`themes.status.${status}`)}
    </span>
  );
}

/** Import: file or text → Check package → report → preview → Save as draft (or replace). */
function ImportPanel({ onSaved, themes }: { onSaved: (key: string) => void; themes: Summary[] }) {
  const { t } = useI18n();
  const run = useRun();
  const [source, setSource] = useState('');
  const [bundle, setBundle] = useState<File | null>(null);
  const [bundleFailure, setBundleFailure] = useState<Report | null>(null);
  const [replacement, setReplacement] = useState<{ key: string; revision: number } | null>(null);
  const qc = useQueryClient();
  const importBundle = async () => {
    if (!bundle) return;
    setBusy(true);
    setBundleFailure(null);
    const saved = await run(async () => {
      try {
        return await upload(Th.importThemeBundle, {
          ...(replacement ? { replaceKey: replacement.key, replaceRevision: replacement.revision } : {}),
        }, bundle);
      } catch (error) {
        if (error instanceof ApiError) {
          const result = Th.ThemeReport.safeParse((error.details as { report?: unknown } | undefined)?.report);
          if (result.success) {
            setBundleFailure(result.data);
            return null;
          }
        }
        throw error;
      }
    });
    setBusy(false);
    if (saved) {
      showToast({ message: t('themes.toast.saved'), kind: 'success' });
      setBundle(null);
      setFileName(null);
      setReplacement(null);
      void qc.invalidateQueries({ queryKey: THEMES_KEY });
      onSaved(saved.key);
    }
  };
  const [fileError, setFileError] = useState<string | null>(null);
  const [fileName, setFileName] = useState<string | null>(null);
  const [checked, setChecked] = useState<{ source: string; report: Report; pkg: Th.PackageDto | null; existingRevision: number | null } | null>(null);
  const [busy, setBusy] = useState(false);
  const preview = checked?.pkg ? previewKey(checked.pkg.key, 'import') : null;

  const check = async () => {
    setBusy(true);
    const r = await run(() => call(Th.validateCustomTheme, { source }));
    setBusy(false);
    if (!r) return;
    setChecked({ source, report: r.report, pkg: r.package, existingRevision: r.existingRevision });
    if (r.package) registerThemePackage(r.package, 'preview', previewKey(r.package.key, 'import'));
  };
  const save = async () => {
    if (!checked?.pkg) return;
    const key = checked.pkg.key;
    const revision = checked.existingRevision;
    const done = revision !== null
      ? await run(() => call(Th.replaceCustomTheme, { key, source: checked.source, revision }), { success: t('themes.toast.replaced'), invalidate: [THEMES_KEY, AVAILABLE_THEMES_KEY] })
      : await run(() => call(Th.createCustomTheme, { source: checked.source }), { success: t('themes.toast.saved'), invalidate: [THEMES_KEY] });
    if (done) {
      setChecked(null);
      setSource('');
      setFileName(null);
      onSaved(key);
    }
  };
  const stale = checked !== null && checked.source !== source;
  return (
    <section className="cc-card cc-stack" aria-labelledby="theme-import-title">
      <h2 className="cc-h2" id="theme-import-title">
        {t('themes.import.heading')}
      </h2>
      <p className="cc-muted">{t('themes.import.intro')}</p>
      <FilePick
        id="theme-import-file"
        label={t('themes.bundle.file')}
        icon={<IconUpload />}
        accept=".json,.cctheme,application/json"
        testId="theme-file"
        status={fileName ? t('file.chosen', { name: fileName }) : t('file.none')}
        onFiles={async ([file]) => {
          setFileError(null);
          if (!file) return;
          setBundle(null);
          setBundleFailure(null);
          if (file.name.toLowerCase().endsWith('.cctheme')) {
            setSource('');
            setChecked(null);
            if (file.size > BUNDLE_LIMITS.zip) setFileError(t('themes.bundle.size'));
            else {
              setBundle(file);
              setFileName(file.name);
            }
            return;
          }
          if (file.size > PACKAGE_LIMITS.maxBytes) {
            setFileError(t('themes.import.fileTooBig', { limit: Math.round(PACKAGE_LIMITS.maxBytes / 1024) }));
            return;
          }
          setFileName(file.name);
          setSource(await file.text());
          setChecked(null);
        }}
      />
      {fileError ? <Alert kind="danger">{fileError}</Alert> : null}
      {bundle ? (
        <div className="cc-row">
          <Select label={t('themes.bundle.replace')} value={replacement?.key ?? ''} onChange={(key) => {
            const theme = themes.find((candidate) => candidate.key === key);
            setReplacement(theme?.revision ? { key, revision: theme.revision } : null);
          }}
            items={[{ id: '', label: t('themes.bundle.new') }, ...themes.filter((theme) => !isThemeKey(theme.key)).map((theme) => ({ id: theme.key, label: theme.key }))]} />
          <Button variant="primary" isDisabled={busy} onPress={() => void importBundle()}>{t('themes.bundle.import')}</Button>
        </div>
      ) : null}
      {bundleFailure ? <ReportView report={bundleFailure} /> : null}
      <TextArea label={t('themes.import.paste')} description={t('themes.import.pasteHint')} value={source} onChange={setSource} rows={10} />
      <div className="cc-row">
        <Button variant="primary" isDisabled={busy || source.trim() === ''} onPress={() => void check()}>
          <IconCheck />
          {t('themes.import.check')}
        </Button>
        {checked?.pkg && !stale ? (
          <Button variant="primary" onPress={() => void save()} data-testid="theme-save">
            <IconUpload />
            {checked.existingRevision !== null ? t('themes.import.replace', { key: checked.pkg.key }) : t('themes.import.saveDraft')}
          </Button>
        ) : null}
      </div>
      {stale ? <Alert kind="warning">{t('themes.import.changed')}</Alert> : null}
      {checked ? <ReportView report={checked.report} /> : null}
      {preview && getCustomTheme(preview) && !stale ? <ThemePackagePreview themeKey={preview} /> : null}
    </section>
  );
}

const ThemeBuild = lazy(() => import('./ThemeBuild.tsx'));

export function ThemesPage() {
  const { t } = useI18n();
  const { build, guided, design, look } = useSearch({ strict: false }) as { build?: string; guided?: string; design?: string; look?: string };
  const navigate = useNavigate();
  const builds = (
    <Suspense fallback={<p role="status">{t('common.loading')}</p>}>
      <ThemeBuild key={build ?? ''} id={build} guided={guided === '1'} showDesign={design === '1'} openLook={look === '1'} onSaved={(key) => {
        showToast({ message: t('themes.build.savedDraft'), kind: 'success' });
        void navigate({ to: '/admin/themes', search: { draft: key }, replace: true });
      }} />
    </Suspense>
  );
  return build
    ? <main className="cc-page cc-stack">{builds}</main>
    : <ThemesCatalogue builds={builds} />;
}

const cataloguePreviewKey = (key: string) => previewKey(key, 'catalogue');

function ThemesCatalogue({ builds }: { builds: ReactNode }) {
  const { t, locale } = useI18n();
  const run = useRun();
  const qc = useQueryClient();
  useCustomThemesVersion();
  const q = useQuery({ queryKey: THEMES_KEY, queryFn: () => call(Th.listCustomThemes, {}) });
  const [shown, setShown] = useState<string | null>(null);
  const [bundleReview, setBundleReview] = useState<Summary | null>(null);
  const [bundleReport, setBundleReport] = useState<Report | null>(null);
  const [shownRevision, setShownRevision] = useState<number | null>(null);
  const [reviewed, setReviewed] = useState(false);
  const [reviewDigest, setReviewDigest] = useState<string | null>(null);
  const [returning, setReturning] = useState<{ key: string; revision: number } | null>(null);
  const [returnNote, setReturnNote] = useState('');
  const [sendingBack, setSendingBack] = useState(false);
  const reviewBuilds = useQuery({ queryKey: ['sensitive', 'theme-builds'], queryFn: () => call(listThemeBuilds, {}),
    enabled: Boolean(q.data?.themes.some((item) => item.bundle) || bundleReview?.proposedBy), staleTime: 0 });
  const reviewBuild = reviewBuilds.data?.builds.find((b) => b.key === bundleReview?.key && b.savedRevision === shownRevision && b.ownerName);
  const sendBack = async () => {
    if (!returning || sendingBack || !returnNote.trim()) return;
    setSendingBack(true);
    try {
      const done = await run(() => call(Th.sendBackThemeRevision, { ...returning, note: returnNote }),
        { success: t('themeDesign.state.returned'), invalidate: [THEMES_KEY, ['sensitive', 'theme-builds']] });
      if (done) {
        setReturning(null);
        setBundleReview(done);
        setReviewed(false);
        setPreviewFocus((n) => n + 1);
      }
    } finally { setSendingBack(false); }
  };
  const publish = async (s: Summary) => {
    if (!reviewed || !reviewDigest || shownRevision === null || shownRevision !== s.pendingRevision) return;
    const done = await run(() => call(Th.publishThemeRevision, { key: s.key, revision: shownRevision, reviewed: true, reviewDigest }),
      { success: t('themes.toast.enabled'), invalidate: [THEMES_KEY, AVAILABLE_THEMES_KEY] });
    if (done) {
      setBundleReview(done);
      setReviewed(false);
      setPreviewFocus((n) => n + 1);
    }
  };
  const [deleting, setDeleting] = useState<Summary | null>(null);
  // `?draft=<key>` (S56h, D-351): the theme approval email and notice open that theme's preview, with focus
  // on its heading and the draft's Enable and Delete beside it. The parameter is then taken out of the
  // address (so a reload or the administrator's own delete does not read as "no longer here").
  const { draft } = useSearch({ strict: false }) as { draft?: string };
  const navigate = useNavigate();
  const opened = useRef<string | null>(null);
  /** The draft the link opened (its preview takes focus and shows the decision buttons). */
  const [fromLink, setFromLink] = useState<string | null>(null);
  /** The linked theme as the server gave it when the link was opened (the cached list can be older). */
  const [linkedSummary, setLinkedSummary] = useState<Summary | null>(null);
  /** The key the link named when the theme was already gone. */
  const [draftGone, setDraftGone] = useState<string | null>(null);
  /** After a decision from the preview: the heading that takes the focus back (the buttons have gone). */
  const [previewFocus, setPreviewFocus] = useState(0);
  const customHeading = useRef<HTMLHeadingElement>(null);
  const focusAfterDelete = useRef(false);

  const showPreview = async (key: string, revision?: number) => {
    const r = await run(() => call(Th.getCustomTheme, { key, ...(revision === undefined ? {} : { revision }) }));
    if (r && registerThemePackage(r.package, 'preview', cataloguePreviewKey(key))) {
      setShown(cataloguePreviewKey(key));
      setFromLink(null);
      setBundleReview(r.summary.bundle ? r.summary : null);
      setBundleReport(r.summary.bundle ? r.report : null);
      setShownRevision(r.summary.bundle ? r.selectedRevision : null);
      setReviewDigest(r.reviewDigest);
      setReviewed(false);
    }
  };
  useEffect(() => {
    if (!draft) {
      // The link is taken out of the address once handled: a later link to the same draft opens it again.
      opened.current = null;
      return;
    }
    if (opened.current === draft) return;
    opened.current = draft;
    // Ask the server, not the cached list: a list fetched minutes ago lacks a draft proposed since, or still
    // holds one another administrator has deleted. Only a "not found" means the theme is gone.
    const key = draft;
    void (async () => {
      try {
        const r = await call(Th.getCustomTheme, { key });
        if (registerThemePackage(r.package, 'preview', cataloguePreviewKey(key))) {
          setDraftGone(null);
          setLinkedSummary(r.summary);
          setBundleReview(r.summary.bundle ? r.summary : null);
          setBundleReport(r.summary.bundle ? r.report : null);
          setShownRevision(r.summary.bundle ? r.selectedRevision : null);
          setReviewDigest(r.reviewDigest);
          setReviewed(false);
          setShown(cataloguePreviewKey(key));
          setFromLink(key);
        }
      } catch (err) {
        if (err instanceof ApiError && err.status === 404) setDraftGone(key);
        else showToast({ message: errorText(t, err), kind: 'error' });
      }
      // The table catches up with the server too (the new row, or the deleted one gone).
      void qc.invalidateQueries({ queryKey: THEMES_KEY });
    })();
    // Keep the scroll position: the preview scrolls itself into view.
    void navigate({ to: '/admin/themes', search: {}, replace: true, resetScroll: false });
    // Once per `draft`.
  }, [draft]);
  // A delete removes the button that opened the dialog (its table row, or the preview), so the dialog's own
  // focus return (a frame after it closes) finds nothing and the focus falls to the page body. Two frames on,
  // the focus goes to the custom themes heading instead, unless something else has taken it by then.
  useEffect(() => {
    if (deleting !== null || !focusAfterDelete.current) return;
    focusAfterDelete.current = false;
    let frame = requestAnimationFrame(() => {
      frame = requestAnimationFrame(() => {
        const active = document.activeElement;
        if (!active || active === document.body) customHeading.current?.focus();
      });
    });
    return () => cancelAnimationFrame(frame);
  }, [deleting]);
  const exportBuiltin = (def: ThemeDefinition) => {
    const key = `${def.key}-copy`;
    download(`${key}.theme.json`, json(packageFromDefinition(def, { key, copyOf: (l, name) => translate(l, 'themes.export.copyName', { name }) })));
  };
  const exportCustom = async (key: string) => {
    const r = await run(() => call(Th.getCustomTheme, { key }));
    if (r) download(`${key}.theme.json`, json(r.package));
  };
  const setStatus = async (s: Summary, enable: boolean) => {
    const ep = enable ? Th.enableCustomTheme : Th.disableCustomTheme;
    const done = await run(() => call(ep, { key: s.key }), { success: t(enable ? 'themes.toast.enabled' : 'themes.toast.disabled'), invalidate: [THEMES_KEY, AVAILABLE_THEMES_KEY] });
    if (done && !enable) removeCustomTheme(s.key);
  };
  const themes = q.data?.themes ?? [];
  const changeTheme = async (s: Summary) => {
    const revision = s.pendingRevision ?? s.publishedRevision ?? s.revision;
    if (!revision) return;
    try {
      const openedBuild = await call(resumeThemeBuild, { key: s.key, revision, lookOnly: true });
      void navigate({ to: '/admin/themes', search: { build: openedBuild.id, look: '1' } });
    } catch (error) {
      const reason = reasonOf(error);
      showToast({ message: reason === 'BUILD_OLDER_THEME' || reason === 'BUILD_NO_SAVED_PICTURES' || reason === 'THEME_REVISION_CHANGED'
        ? t(`themes.build.error.${reason}`) : errorText(t, error), kind: 'error' });
    }
  };
  const linked = fromLink ? (themes.find((x) => x.key === fromLink) ?? (linkedSummary?.key === fromLink ? linkedSummary : undefined)) : undefined;
  const enableLinked = async (s: Summary) => {
    const done = await run(() => call(Th.enableCustomTheme, { key: s.key }), { success: t('themes.toast.enabled'), invalidate: [THEMES_KEY, AVAILABLE_THEMES_KEY] });
    if (!done) return;
    setLinkedSummary(done);
    setPreviewFocus((n) => n + 1);
  };
  return (
    <main className="cc-page cc-stack" data-testid="admin-themes">
      <h1 className="cc-h1">{t('themes.title')}</h1>
      <p className="cc-muted">{t('themes.intro')}</p>
      {draftGone ? <Alert kind="warning">{t('themes.draftGone', { key: draftGone })}</Alert> : null}
      {builds}

      <section className="cc-card cc-stack" aria-labelledby="builtin-themes-title">
        <h2 className="cc-h2" id="builtin-themes-title">
          {t('themes.builtin.heading')}
        </h2>
        <ul className="cc-theme-catalogue">
          {THEME_LIST.map((def) => (
            <li key={def.key} className="cc-stack">
              <ThemePreview theme={def.key} compact />
              <div className="cc-row">
                <span className="cc-muted">{t(def.key === DEFAULT_THEME ? 'themes.builtin.default' : 'themes.builtin.badge')}</span>
                <Button size="small" onPress={() => setShown(def.key)}>
                  {t('themes.action.preview')}
                </Button>
                <Button size="small" onPress={() => window.location.assign(urlFor(Th.exportThemeBundle, { key: def.key }))}>
                  {t('themes.bundle.download')}
                </Button>
                <Button size="small" onPress={() => exportBuiltin(def)}>
                  <IconFile />
                  {t('themes.action.export')}
                </Button>
              </div>
              {isThemeKey(def.key) ? <CopyThemeButton theme={def.key} name={t(def.labelKey)} role="admin" onOpen={async (id) => {
                void qc.invalidateQueries({ queryKey: ['sensitive', 'theme-builds'], exact: true });
                await navigate({ to: '/admin/themes', search: { build: id, look: '1' } });
              }} /> : null}
            </li>
          ))}
        </ul>
      </section>

      <section className="cc-card cc-stack cc-imported-themes" aria-labelledby="custom-themes-title">
        <h2 className="cc-h2" id="custom-themes-title" ref={customHeading} tabIndex={-1}>
          {t('themes.imported.heading')}
        </h2>
        <p className="cc-muted">{t('themes.imported.intro', { limit: q.data?.limit ?? PACKAGE_LIMITS.maxCustomThemes })}</p>
        {q.data?.assetBytes ? <p className="cc-muted">{t('themes.bundle.backup', { size: (q.data.assetBytes / 1048576).toFixed(2), backup: (90 * q.data.assetBytes / 1048576).toFixed(1) })}</p> : null}
        <DataTable
          stack
          caption={t('themes.imported.heading')}
          emptyText={t('themes.imported.empty')}
          rows={themes}
          rowKey={(r) => r.key}
          columns={[
            { key: 'name', header: t('themes.col.name'), stackRole: 'title', render: (r) => r.name[locale], sortValue: (r) => r.name[locale] },
            { key: 'key', header: t('themes.col.key'), render: (r) => <code>{r.key}</code> },
            {
              key: 'status',
              header: t('themes.col.status'),
              render: (r) => (
                <>
                  {r.returned ? <p>{t('themeDesign.state.returned')}</p> : <StatusWord status={r.status} />}
                  {r.returned && r.status === 'enabled' ? <StatusWord status={r.status} /> : null}
                  {/* A teacher's proposal (S27d, D-196): who suggested it, so the administrator can ask before enabling. */}
                  {r.proposedBy ? (
                    <span className="cc-muted" style={{ display: 'block' }} data-testid={`theme-proposed-${r.key}`}>
                      {t('themes.proposedBy', { name: r.proposedBy.name })}
                    </span>
                  ) : null}
                  {/* S56g (D-321): a finished built-in theme has taken this key; the package can only be exported or deleted. */}
                  {isThemeKey(r.key) ? (
                    <span className="cc-muted" style={{ display: 'block' }} data-testid={`theme-builtin-key-${r.key}`}>
                      {t('themes.builtinKey')}
                    </span>
                  ) : null}
                </>
              ),
            },
            {
              key: 'used',
              header: t('themes.col.usedBy'),
              render: (r) => [t('themes.usedBy.classes', { count: r.classCount }), r.board ? t('themes.usedBy.board') : null].filter(Boolean).join(' · '),
            },
            {
              key: 'actions',
              header: t('themes.col.actions'),
              render: (r) => {
                const pending = r.pendingRevision != null;
                const teacherBuild = reviewBuilds.data?.builds.find((b) => b.key === r.key && (b.teacherOwned || b.ownerName));
                const published = pending ? r.publishedRevision : null;
                const exportBundle = (revision?: number) => window.location.assign(urlFor(Th.exportThemeBundle, { key: r.key, ...(revision === undefined ? {} : { revision }) }));
                return (
                  <div className="cc-row">
                    <Button size="small" onPress={() => void showPreview(r.key, r.pendingRevision ?? r.publishedRevision ?? undefined)}>
                      {pending ? t('themes.bundle.previewPending', { revision: r.revision! }) : t('themes.action.preview')}
                    </Button>
                    {published != null ? <Button size="small" onPress={() => void showPreview(r.key, published)}>{t('themes.bundle.previewPublished', { revision: published })}</Button> : null}
                    {teacherBuild ? <p>{t(r.pendingRevision !== null && !r.returned ? 'themeDesign.teacherOwnedWaiting' : 'themeDesign.teacherOwned', { name: teacherBuild.ownerName ?? t('themeDesign.teacherUnknown') })}</p> : null}
                    {reviewBuilds.isSuccess && !teacherBuild && !r.returned && !isThemeKey(r.key) ? <Button size="small" onPress={() => void changeTheme(r)}>{t('themes.build.changeSaved')}</Button> : null}
                    {isThemeKey(r.key) || r.returned && !r.publishedRevision ? null : r.status === 'enabled' ? (
                      <Button size="small" variant="danger-outline" onPress={() => void setStatus(r, false)}>
                        {t('themes.action.disable')}
                      </Button>
                    ) : (
                      <Button size="small" variant="primary" onPress={() => void (r.bundle && r.publishedRevision == null ? showPreview(r.key) : setStatus(r, true))} data-testid={`theme-enable-${r.key}`}>
                        {t('themes.action.enable')}
                      </Button>
                    )}
                    <Button size="small" onPress={() => r.bundle ? exportBundle(pending ? r.revision : undefined) : void exportCustom(r.key)}>
                      <IconFile />
                      {pending ? t('themes.bundle.exportPending', { revision: r.revision! }) : t('themes.action.export')}
                    </Button>
                    {published != null ? <Button size="small" onPress={() => exportBundle(published)}><IconFile />{t('themes.bundle.exportPublished', { revision: published })}</Button> : null}
                    <Button size="small" variant="danger" onPress={() => setDeleting(r)}>
                      <IconTrash />
                      {t('themes.action.delete')}
                    </Button>
                  </div>
                );
              },
            },
          ]}
        />
      </section>

      {shown ? (
        <ThemePackagePreview
          key={shown}
          themeKey={shown}
          onClose={() => setShown(null)}
          focusOnOpen={fromLink !== null && shown === cataloguePreviewKey(fromLink)}
          focusRequest={previewFocus}
          revisionLabel={bundleReview && shown === cataloguePreviewKey(bundleReview.key) && shownRevision !== null
            ? t(shownRevision === bundleReview.publishedRevision ? 'themes.bundle.labelPublished' : 'themes.bundle.labelPending', { revision: shownRevision })
            : undefined}
          actions={bundleReview && shown === cataloguePreviewKey(bundleReview.key) && shownRevision !== null && shownRevision === bundleReview.pendingRevision && !isThemeKey(bundleReview.key) ? (
            <div className="cc-stack">
              <label className="cc-row" style={{ minBlockSize: 'var(--cc-touch)' }}>
                <input type="checkbox" checked={reviewed} onChange={(event) => setReviewed(event.currentTarget.checked)} />
                {t('themes.bundle.review')}
              </label>
              {reviewBuild ? <div><p>{t('themes.proposedBy', { name: reviewBuild.ownerName ?? '' })}</p><p>{t('themeDesign.used', { count: reviewBuild.used ?? 0 })}</p></div> : null}
              <div className="cc-row">
                <Button variant="primary" isDisabled={!reviewed} onPress={() => void publish(bundleReview)}>{t('themes.bundle.publish', { revision: shownRevision })}</Button>
                {reviewBuild ? <Button onPress={() => { setReturnNote(''); setReturning({ key: bundleReview.key, revision: shownRevision }); }}>{t('themeDesign.sendBack')}</Button> : null}
              </div>
            </div>
          ) : linked && shown === cataloguePreviewKey(linked.key) ? (linked.status === 'draft' && !linked.returned ? (
            <div className="cc-row" role="group" aria-label={t('themes.preview.decide')} data-testid="theme-preview-decide">
              {isThemeKey(linked.key) ? (
                <span className="cc-muted">{t('themes.builtinKey')}</span>
              ) : (
                <Button size="small" variant="primary" onPress={() => void enableLinked(linked)} data-testid="theme-preview-enable">
                  {t('themes.action.enable')}
                </Button>
              )}
              <Button size="small" variant="danger" onPress={() => setDeleting(linked)} data-testid="theme-preview-delete">
                <IconTrash />
                {t('themes.action.delete')}
              </Button>
            </div>
          ) : (
            // Already decided (by another administrator, or disabled later): say so instead of no buttons at all.
            <p className="cc-muted" data-testid="theme-preview-state">
              {linked.returned ? t('themeDesign.state.returned') : t(`notifications.admin.themeState.${linked.status}`)}
            </p>
          )) : null}
        />
      ) : null}

      {/* Use the report from the same revision response as the preview, not a save receipt keyed by theme. */}
      {bundleReview && shown === cataloguePreviewKey(bundleReview.key) && bundleReport ? <ReportView report={bundleReport} /> : null}

      <ImportPanel themes={themes} onSaved={(key) => void showPreview(key)} />
      <Modal title={t('themeDesign.sendBack')} isOpen={returning !== null} dismissable={!sendingBack}
        onOpenChange={(open) => { if (!open && !sendingBack) setReturning(null); }}>
        <form className="cc-stack" onSubmit={(event) => { event.preventDefault(); void sendBack(); }}>
          <TextArea label={t('themeDesign.returnNote')} description={t('themeDesign.returnNoteHint')} value={returnNote} onChange={setReturnNote} maxLength={500} rows={3} autoFocus isRequired />
          <DialogActions>
            <Button isDisabled={sendingBack} onPress={() => setReturning(null)}>{t('common.cancel')}</Button>
            <Button type="submit" variant="primary" isDisabled={!returnNote.trim()} isPending={sendingBack}>{t('themeDesign.sendBack')}</Button>
          </DialogActions>
        </form>
      </Modal>

      <ConfirmDestructive
        isOpen={deleting !== null}
        onOpenChange={(open) => !open && setDeleting(null)}
        title={t('themes.delete.title', { name: deleting?.name[locale] ?? '' })}
        description={[
          t(deleting?.board ? 'themes.delete.descriptionBoard' : 'themes.delete.description', { count: deleting?.classCount ?? 0, theme: translate(locale, `theme.${DEFAULT_THEME}`) }),
          // S56g (D-321): a new package under a built-in's key, finished or not, is refused, so an export does not bring this one back.
          deleting && isThemeKey(deleting.key) ? t('themes.delete.reservedKey', { key: deleting.key }) : '',
        ]
          .filter(Boolean)
          .join(' ')}
        confirmText={deleting?.key ?? ''}
        actionLabel={t('themes.action.delete')}
        onConfirm={async () => {
          if (!deleting) return;
          const key = deleting.key;
          await call(Th.deleteCustomTheme, { key, confirm: key });
          removeCustomTheme(key);
          removeCustomTheme(cataloguePreviewKey(key));
          if (shown === cataloguePreviewKey(key)) setShown(null);
          if (fromLink === key) setFromLink(null);
          // The Delete button that opened the dialog (its row, or the preview) has gone.
          focusAfterDelete.current = true;
          setDeleting(null);
          await qc.invalidateQueries({ queryKey: THEMES_KEY });
          await qc.invalidateQueries({ queryKey: AVAILABLE_THEMES_KEY });
          showToast({ message: t('themes.toast.deleted'), kind: 'success' });
        }}
      />
    </main>
  );
}
