/** S61 (THM-10): the school makes and reviews pictures here; publishing stays in the theme catalogue. */
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useNavigate } from '@tanstack/react-router';
import { useEffect, useId, useMemo, useRef, useState, type ReactNode } from 'react';
import { v7 as uuidv7 } from 'uuid';
import * as Build from '../../../shared/contracts/themeBuilds.ts';
import type { ThemeReportDto } from '../../../shared/contracts/themes.ts';
import { buildPictureMinimum } from '../../../shared/themePackage/slots.ts';
import { reasonOf } from '../../lib/errors.ts';
import '../../../shared/i18n/areas/aiConnections.ts';
import { pickText, type MessageKey } from '../../../shared/i18n/index.ts';
import { ApiError, call, upload } from '../../lib/api.ts';
import { useI18n } from '../../lib/i18n.tsx';
import { isTrustedPictureUrl } from '../../themes/css.ts';
import { Button, buttonClass } from '../../ui/Button.tsx';
import { ConfirmDestructive, DialogActions, Modal } from '../../ui/Dialog.tsx';
import { Alert } from '../../ui/Feedback.tsx';
import { Select, TextArea } from '../../ui/Fields.tsx';
import { FilePick } from '../../ui/FilePick.tsx';
import { IconUpload } from '../../ui/icons.tsx';
import { BuildStart, BuildTextFields, buildError, completeBuildTexts, trimBuildTexts } from './ThemeBuildStart.tsx';
import { BuildPreview, borrowedPicture, buildBase, buildPreview, ownPicture, pictureSlot } from './ThemeBuildPreview.tsx';
import { ReportView } from './Themes.tsx';
import './themeBuild.css';

const LIST = ['sensitive', 'theme-builds'] as const;
const buildKey = (id: string) => [...LIST, id];
const isDerived = (id: string) => Build.DERIVED_PICTURES.includes(id);
const IDLE = 'mascot.idle';
const isMascot = (id: string) => id.startsWith('mascot.');
const isWorking = (picture: Build.BuildPicture) => picture.state === 'queued' || picture.state === 'making';
type Saved = (key: string, report: ThemeReportDto) => void;
type Readiness = NonNullable<Awaited<ReturnType<typeof listBuilds>>['notReady']>;
const listBuilds = () => call(Build.listThemeBuilds, {});

const groupOf = (id: string) => {
  if (isMascot(id)) return 'mascot';
  if (id.startsWith('illustration.')) return 'illustrations';
  if (id === 'topBand' || id.startsWith('frame.') || id.startsWith('counter.')) return 'frame';
  if (id.startsWith('ambient.') || id.startsWith('celebration.')) return 'small';
  return 'scene';
};
const GROUPS = ['mascot', 'scene', 'frame', 'small', 'illustrations'] as const;

function pictureName(t: ReturnType<typeof useI18n>['t'], id: string) {
  const info = pictureSlot(id);
  return info ? t(`themes.build.picture.${info.slot}` as MessageKey, { number: info.index + 1 }) : id;
}

function ReadinessNotice({ reason }: { reason: Readiness }) {
  const { t } = useI18n();
  return (
    <Alert kind="warning">
      <div className="cc-stack">
        <p>{t(`themes.build.readiness.${reason}`)}</p>
        <p>{t('themes.build.readiness.edit')}</p>
        <div><a className={buttonClass()} href="/admin/ai-tools">{t('themes.build.readiness.link')}</a></div>
      </div>
    </Alert>
  );
}

export default function ThemeBuild({ id, onSaved }: { id: string | undefined; onSaved: Saved }) {
  const { t } = useI18n();
  const list = useQuery({ queryKey: LIST, queryFn: listBuilds, retry: false });
  const reason = list.data?.notReady;
  return (
    <section className="cc-theme-build cc-stack" aria-labelledby="theme-build-heading">
      {id ? <BuildDetail id={id} onSaved={onSaved} reason={reason ?? null} canMake={list.isSuccess && reason === null}>
        {list.isError ? <Alert>{buildError(t, list.error)}</Alert> : null}
      </BuildDetail> : <BuildList list={list.data?.builds} reason={reason ?? null}
        error={list.isError ? buildError(t, list.error) : ''} />}
    </section>
  );
}

function BuildList({ list, reason, error }: { list: Build.ThemeBuildSummary[] | undefined; reason: Readiness | null; error: string }) {
  const { t, locale } = useI18n();
  const qc = useQueryClient();
  const navigate = useNavigate();
  const [start, setStart] = useState(false);
  const [deleting, setDeleting] = useState<Build.ThemeBuildSummary | null>(null);
  const heading = useRef<HTMLHeadingElement>(null);
  const focusOnList = useRef(false);
  useEffect(() => {
    if (start || deleting || !focusOnList.current) return;
    focusOnList.current = false;
    let frame = requestAnimationFrame(() => {
      frame = requestAnimationFrame(() => {
        if (document.activeElement === document.body) heading.current?.focus();
      });
    });
    return () => cancelAnimationFrame(frame);
  }, [start, deleting]);
  return (
    <div className="cc-card cc-stack">
      <h2 id="theme-build-heading" className="cc-h2" ref={heading} tabIndex={-1}>{t('themes.build.heading')}</h2>
      <p>{t('themes.build.retention')}</p>
      {reason ? <ReadinessNotice reason={reason} /> : null}
      {error ? <Alert>{error}</Alert> : null}
      {list?.length ? <ul className="cc-stack">
        {list.map((item) => {
          const name = pickText(item.name, locale);
          return (
            <li key={item.id} className="cc-stack">
              <strong>{name}</strong>
              <span>{t('themes.build.count', { ready: item.ready, total: item.total })}</span>
              <div className="cc-row">
                <a className={buttonClass()} href={Build.themeBuildPath(item.id)}>{t('themes.build.open', { name })}</a>
                <Button variant="danger" onPress={() => setDeleting(item)}>{t('themes.build.delete', { name })}</Button>
              </div>
            </li>
          );
        })}
      </ul> : list ? <p>{t('themes.build.empty')}</p> : !error ? <p role="status">{t('common.loading')}</p> : null}
      {start ? (
        <BuildStart onCancel={() => { focusOnList.current = true; setStart(false); }} onCreated={(build) => {
          qc.setQueryData(buildKey(build.id), build);
          void qc.invalidateQueries({ queryKey: LIST, exact: true });
          void navigate({ to: '/admin/themes', search: { build: build.id } });
        }} />
      ) : <div><Button variant="primary" onPress={() => setStart(true)}>{t('themes.build.start')}</Button></div>}
      <ConfirmDestructive isOpen={deleting !== null} onOpenChange={(open) => { if (!open) setDeleting(null); }}
        title={t('themes.build.deleteTitle', { name: deleting ? pickText(deleting.name, locale) : '' })}
        description={t('themes.build.deleteDescription')} confirmText={deleting?.key ?? ''}
        actionLabel={t('themes.action.delete')} onConfirm={async () => {
          if (!deleting) return;
          await call(Build.deleteThemeBuild, { id: deleting.id });
          qc.setQueryData<Awaited<ReturnType<typeof listBuilds>>>(LIST, (previous) => previous ? {
            ...previous, builds: previous.builds.filter((item) => item.id !== deleting.id),
          } : previous);
          qc.removeQueries({ queryKey: buildKey(deleting.id) });
          focusOnList.current = true;
          setDeleting(null);
          void qc.invalidateQueries({ queryKey: LIST, exact: true });
        }} />
    </div>
  );
}

function BuildDetail({ id, reason, canMake, onSaved, children }: {
  id: string;
  reason: Readiness | null;
  canMake: boolean;
  onSaved: Saved;
  children: ReactNode;
}) {
  const { t } = useI18n();
  const qc = useQueryClient();
  const key = buildKey(id);
  const query = useQuery({
    queryKey: key, retry: false, refetchOnWindowFocus: false, refetchOnReconnect: false,
    queryFn: async () => {
      const next = await call(Build.getThemeBuild, { id });
      const previous = qc.getQueryData<Build.ThemeBuild>(key);
      return previous && previous.version > next.version ? previous : next;
    },
  });
  const { refetch } = query;
  const working = (query.data?.working ?? 0) > 0;
  useEffect(() => {
    if (!working) return;
    let timer: ReturnType<typeof setInterval> | undefined;
    const visibility = () => {
      clearInterval(timer);
      if (document.visibilityState !== 'hidden') {
        timer = setInterval(() => {
          if (document.visibilityState !== 'hidden') void refetch({ cancelRefetch: false });
        }, 3000);
      }
    };
    visibility();
    document.addEventListener('visibilitychange', visibility);
    return () => { clearInterval(timer); document.removeEventListener('visibilitychange', visibility); };
  }, [working, refetch]);
  return (
    <>
      <div><a className={buttonClass()} href="/admin/themes">{t('themes.build.back')}</a></div>
      {!query.data ? <h1 id="theme-build-heading" className="cc-h1">{t('themes.build.heading')}</h1> : null}
      {children}
      {query.isError ? <Alert>{buildError(t, query.error)}</Alert> : null}
      {query.data ? <BuildEditor build={query.data} reason={reason} canMake={canMake} onSaved={onSaved}
        setBuild={(next) => qc.setQueryData<Build.ThemeBuild>(key, (previous) => previous && previous.version > next.version ? previous : next)} />
        : query.isPending ? <p role="status">{t('common.loading')}</p> : null}
    </>
  );
}

type MakePlan = { source: string; opId: string; pictures: Build.BuildPicture[]; idleFirst: boolean; version: number; left: Build.BuildPicturesLeft; limited: boolean };

function planPictures(build: Build.ThemeBuild, candidates: Build.BuildPicture[]) {
  let pictures = candidates.filter((p) => Build.BUILD_PICTURES.includes(p.id) && !isDerived(p.id) && !isWorking(p));
  const idle = build.pictures.find((p) => p.id === IDLE);
  const idleFirst = !idle?.sha && pictures.some((p) => Build.needsIdleMascot(p.id));
  if (idleFirst) {
    pictures = pictures.filter((p) => !Build.needsIdleMascot(p.id));
    if (idle && !pictures.includes(idle) && !isWorking(idle) && idle.failure !== 'uncertain') pictures.unshift(idle);
  }
  return { pictures, idleFirst };
}

const missing = (p: Build.BuildPicture) => !p.sha && p.failure !== 'uncertain';

function BuildEditor({ build, setBuild, canMake, reason, onSaved }: {
  build: Build.ThemeBuild;
  setBuild: (build: Build.ThemeBuild) => void;
  canMake: boolean;
  reason: Readiness | null;
  onSaved: Saved;
}) {
  const { t, locale } = useI18n();
  const { id } = build;
  const heading = useRef<HTMLHeadingElement>(null);
  useEffect(() => { heading.current?.focus({ preventScroll: true }); }, []);
  const [textEdits, setTextEdits] = useState<Build.BuildTexts | null>(null);
  const texts = textEdits ?? build.texts;
  const textDirty = !!textEdits && (Object.keys(texts) as Array<keyof Build.BuildTexts>).some((field) => texts[field] !== build.texts[field]);
  const [notes, setNotes] = useState<Record<string, string>>({});
  const dirty = textDirty || build.pictures.some((picture) => notes[picture.id] !== undefined && notes[picture.id] !== picture.note);
  const [busy, setBusy] = useState(false);
  const locked = useRef(false);
  const [error, setError] = useState('');
  const [saved, setSaved] = useState('');
  const [report, setReport] = useState<ThemeReportDto | null>(null);
  const [replace, setReplace] = useState(false);
  const [plan, setPlan] = useState<MakePlan | null>(null);
  const [retry, setRetry] = useState<MakePlan | null>(null);
  const [uploading, setUploading] = useState<string | null>(null);
  const [idleRequested, setIdleRequested] = useState(false);
  const base = useMemo(() => buildBase(build.package), [build.package]);
  const preview = useMemo(() => base ? buildPreview(base, id, build.pictures, build.bandColor) : null, [base, id, build.pictures, build.bandColor]);
  const ownPoses = build.pictures.filter((p) => isMascot(p.id) && p.choice === 'own' && p.sha).length;
  const partialMascot = ownPoses > 0 && ownPoses < build.pictures.filter((p) => isMascot(p.id)).length;
  const available = Build.picturesAvailable(build.left);

  const run = async (action: () => Promise<void>, onError = (err: unknown) => setError(buildError(t, err))) => {
    if (locked.current) return;
    locked.current = true;
    setBusy(true);
    setSaved('');
    setError('');
    try { await action(); } catch (err) { onError(err); } finally {
      locked.current = false;
      setBusy(false);
    }
  };
  const updatePicture = (picture: string, fields: { note?: string; choice?: Build.BuildPicture['choice'] }) =>
    run(async () => {
      setBuild(await call(Build.updateBuildPicture, { id, picture, ...fields }));
      if (fields.note !== undefined) {
        setNotes(({ [picture]: _saved, ...others }) => others);
      }
      setSaved(t('common.saved'));
    });

  const makeDisabled = (source: string, candidates: Build.BuildPicture[]) =>
    busy || !canMake || dirty || (retry ? retry.source !== source : (available === 0 || !planPictures(build, candidates).pictures.length));
  const ask = (source: string, candidates: Build.BuildPicture[]) => {
    if (makeDisabled(source, candidates)) return;
    if (retry) {
      setPlan(retry);
      return;
    }
    const { pictures, idleFirst } = planPictures(build, candidates);
    setPlan({ source, opId: uuidv7(), pictures: pictures.slice(0, available), idleFirst,
      version: build.version, left: build.left, limited: pictures.length > available });
  };
  const confirm = () => {
    if (locked.current || !plan || !canMake || dirty) return;
    const request = plan;
    void run(async () => {
      try {
        setBuild(await call(Build.makeBuildPictures, { id, pictures: request.pictures.map((p) => p.id), opId: request.opId, version: request.version }));
      } catch (error) {
        if (reasonOf(error) === 'BUILD_CHANGED' || reasonOf(error) === 'BUILD_LIMIT_CHANGED') {
          try { setBuild(await call(Build.getThemeBuild, { id })); } catch { /* Keep the original error. */ }
        }
        throw error;
      }
      setRetry(null);
      if (request.pictures.some((p) => p.id === IDLE)) setIdleRequested(true);
    }, (err) => {
      // A lost reply (including an upstream 5xx) does not tell us whether the server accepted the job.
      setRetry(!(err instanceof ApiError) || err.status >= 500 ? request : null);
      setError(buildError(t, err));
    }).finally(() => setPlan(null));
  };
  const saveDraft = (replaceCurrent = false) => run(async () => {
    setReport(null);
    setReplace(false);
    const result = await call(Build.saveThemeBuild, { id, ...(replaceCurrent ? { replace: true as const } : {}) });
    if (result.theme) onSaved(result.theme.key, result.report);
    else setReport(result.report);
  }, (err) => {
    if (reasonOf(err) === 'THEME_REVISION_CHANGED') setReplace(true);
    else setError(buildError(t, err));
  });

  return (
    <>
      <h1 id="theme-build-heading" ref={heading} tabIndex={-1} className="cc-h1">{pickText(build.name, locale)}</h1>
      <p>{t('themes.build.retention')}</p>
      {reason ? <ReadinessNotice reason={reason} /> : null}
      <form className="cc-card cc-stack" onSubmit={(e) => {
        e.preventDefault();
        if (!completeBuildTexts(texts)) {
          setError(t('themes.build.required'));
          return;
        }
        if (!textDirty) return;
        void run(async () => {
          setBuild(await call(Build.updateThemeBuild, { id, texts: trimBuildTexts(texts) }));
          setTextEdits(null);
          setSaved(t('common.saved'));
        });
      }}>
        <BuildTextFields texts={texts} onChange={setTextEdits} disabled={busy} heading="h2" />
        <div><Button type="submit" aria-disabled={!textDirty}>{t('themes.build.saveTexts')}</Button></div>
      </form>
      <div className="cc-card cc-stack">
        <div role="status">
          <p>{t('themes.build.count', { ready: build.ready, total: build.total })}</p>
          <p>{t('themes.build.left', build.left)}</p>
          {!available ? <p>{t('themes.build.zero')}</p> : null}
          {build.working ? <p>{t('themes.build.working', { count: build.working })}</p> : null}
          {saved ? <p>{saved}</p> : null}
        </div>
        {dirty ? <p role="status">{t('themes.build.unsaved')}</p> : null}
        {error ? <Alert>{error}</Alert> : null}
        {retry ? <div className="cc-stack">
          <p>{t('themes.build.retryHint')}</p>
          <div><Button aria-disabled={busy || !canMake || dirty} onPress={() => {
            if (!busy && canMake && !dirty) setPlan(retry);
          }}>{t('themes.build.retryRequest')}</Button></div>
        </div> : null}
        <div className="cc-row">
          <Button aria-disabled={makeDisabled('all', build.pictures.filter(missing))}
            onPress={() => ask('all', build.pictures.filter(missing))}>{t('themes.build.makeAll')}</Button>
          <Button aria-disabled={busy || !build.working} onPress={() => {
            if (build.working) void run(async () => { setBuild(await call(Build.cancelBuildPictures, { id })); });
          }}>{t('themes.build.stop')}</Button>
          <a href="#theme-build-preview" className={buttonClass()}>{t('themes.build.preview')}</a>
          <Button variant="primary" aria-disabled={busy || build.working > 0} onPress={() => {
            if (!build.working) void saveDraft();
          }}>{t('themes.import.saveDraft')}</Button>
        </div>
        {build.working ? <p>{t('themes.build.stopHint')}</p> : null}
      </div>
      {report ? <ReportView report={report} build /> : null}
      {GROUPS.map((group) => {
        const items = build.pictures.filter((p) => Build.BUILD_PICTURES.includes(p.id) && groupOf(p.id) === group);
        const candidates = items.filter(missing);
        if (!items.length) return null;
        const label = t(`themes.build.group.${group}`);
        return (
          <section key={group} className="cc-stack" aria-labelledby={`theme-build-${group}`}>
            <h2 id={`theme-build-${group}`} className="cc-h2">{label}</h2>
            {(group === 'mascot' || group === 'illustrations') && (!build.pictures.find((p) => p.id === IDLE)?.sha || (group === 'mascot' && idleRequested))
              ? <p role="status">{t(build.pictures.find((p) => p.id === IDLE)?.sha ? 'themes.build.idleReview' : 'themes.build.idleFirst')}</p> : null}
            <div><Button aria-disabled={makeDisabled(group, candidates)}
              onPress={() => ask(group, candidates)}>{t('themes.build.makeGroup', { group: label })}</Button></div>
            <div className="cc-theme-build-grid">
              {items.map((picture) => {
                const own = ownPicture(id, picture);
                const borrowed = borrowedPicture(base, picture.id);
                const url = own ?? (picture.choice === 'base' && borrowed && isTrustedPictureUrl(borrowed) ? borrowed : undefined);
                const derived = isDerived(picture.id);
                const name = pictureName(t, picture.id);
                const note = notes[picture.id] ?? picture.note;
                return (
                  <article key={picture.id} className="cc-card cc-stack" aria-labelledby={`build-picture-${picture.id}`}>
                    <h3 id={`build-picture-${picture.id}`} className="cc-h3">{name}</h3>
                    {url ? <div className="cc-theme-build-image" data-theme={preview?.key}>
                      <img src={url} alt={name} loading="lazy" decoding="async" />
                    </div> : <p>{t('themes.build.noPicture')}</p>}
                    <div role="status">
                      <p>{t(`themes.build.state.${picture.state}`)}</p>
                      {picture.failure ? <p>{t(`themes.build.failure.${picture.failure}`)}</p> : null}
                    </div>
                    {derived ? <p>{t('themes.build.derived')}</p> : null}
                    <div className="cc-row">
                      {!derived ? <Button aria-disabled={makeDisabled(picture.id, [picture])}
                        onPress={() => ask(picture.id, [picture])}>{t(picture.attempts || picture.sha ? 'themes.build.tryAgain' : 'themes.build.make')}</Button> : null}
                      <Button aria-disabled={busy || isWorking(picture)} onPress={() => {
                        if (!busy && !isWorking(picture)) setUploading(picture.id);
                      }}>{t('themes.build.upload')}</Button>
                    </div>
                    <Select label={t('themes.build.choice')} value={picture.choice}
                      disabled={isWorking(picture)} items={Build.BUILD_CHOICES.map((choice) => ({
                        id: choice, label: t(`themes.build.choice.${choice}`), disabled: choice === 'own' && !own,
                      }))} onChange={(choice) => {
                        if (choice === 'own' || choice === 'base' || choice === 'none') void updatePicture(picture.id, { choice });
                      }} />
                    {!derived ? <>
                      <TextArea label={t('themes.build.note')} rows={2} maxLength={Build.BUILD_TEXT_LIMITS.note}
                        isReadOnly={busy} value={note} onChange={(value) => setNotes((prev) => ({ ...prev, [picture.id]: value }))} />
                      <div><Button aria-disabled={busy || note === picture.note} onPress={() => {
                        if (note !== picture.note) void updatePicture(picture.id, { note: note.trim() });
                      }}>{t('themes.build.saveNote')}</Button></div>
                      <Prompt text={picture.prompt} />
                    </> : null}
                  </article>
                );
              })}
            </div>
          </section>
        );
      })}
      <div className="cc-stack" id="theme-build-preview" tabIndex={-1}>
        {partialMascot ? <p>{t('themes.issue.BUILD_PARTIAL_MASCOT')}</p> : null}
        <BuildPreview definition={preview} />
      </div>
      <Modal isOpen={plan !== null} onOpenChange={(open) => { if (!open && !locked.current) setPlan(null); }}
        title={t('themes.build.confirm')} dismissable={!busy}>
        {plan ? <div className="cc-stack">
          <p>{t('themes.build.cost', { count: plan.pictures.length })}</p>
          <p>{t('themes.build.left', plan.left)}</p>
          {plan.limited ? <p>{t('themes.build.over', { count: plan.pictures.length })}</p> : null}
          {retry ? <p>{t('themes.build.retryCost')}</p> : null}
          {plan.idleFirst ? <p>{t('themes.build.idleFirst')}</p> : null}
          <details className="cc-theme-build-prompt">
            <summary>{t('themes.build.prompt')}</summary>
            <ul className="cc-stack">
              {plan.pictures.map((picture) => <li key={picture.id}>
                <strong>{pictureName(t, picture.id)}</strong>
                <pre>{picture.prompt ?? t('themes.build.promptMissing')}</pre>
              </li>)}
            </ul>
          </details>
          <DialogActions>
            <Button autoFocus isDisabled={busy} onPress={() => setPlan(null)}>{t('common.cancel')}</Button>
            <Button variant="primary" isPending={busy} isDisabled={!canMake || dirty} onPress={confirm}>{t('themes.build.make')}</Button>
          </DialogActions>
        </div> : null}
      </Modal>
      <Modal isOpen={replace} onOpenChange={setReplace} title={t('themes.build.replace')}>
        <p>{t('themes.build.error.THEME_REVISION_CHANGED')}</p>
        <DialogActions>
          <Button autoFocus onPress={() => setReplace(false)}>{t('common.cancel')}</Button>
          <Button variant="danger" onPress={() => void saveDraft(true)}>{t('themes.build.replace')}</Button>
        </DialogActions>
      </Modal>
      {uploading ? <PictureUpload key={uploading} picture={uploading} name={pictureName(t, uploading)} busy={busy}
        onClose={() => setUploading(null)} onUpload={(file, onError) => run(async () => {
          setBuild(await upload(Build.uploadBuildPicture, { id, picture: uploading, rights: 'yes' }, file));
          setSaved(t('common.saved'));
          setUploading(null);
        }, onError)} /> : null}
    </>
  );
}

function Prompt({ text }: { text: string | null }) {
  const { t } = useI18n();
  return <details className="cc-theme-build-prompt">
    <summary>{t('themes.build.prompt')}</summary>
    <pre>{text ?? t('themes.build.promptMissing')}</pre>
  </details>;
}

function PictureUpload({ picture, name, busy, onClose, onUpload }: {
  picture: string;
  name: string;
  busy: boolean;
  onClose: () => void;
  onUpload: (file: File, onError: (err: unknown) => void) => Promise<void>;
}) {
  const { t } = useI18n();
  const id = useId();
  const slot = pictureSlot(picture)!.slot;
  const { w, h, kind } = buildPictureMinimum(slot);
  const [file, setFile] = useState<File | null>(null);
  const [rights, setRights] = useState(false);
  const [error, setError] = useState('');
  return (
    <Modal isOpen onOpenChange={(open) => { if (!open && !busy) onClose(); }} dismissable={!busy}
      title={t('themes.build.uploadFor', { picture: name })}>
      <div className="cc-stack">
        <p>{t('themes.build.minimum', { w, h })}</p>
        {kind === 'cutout' ? <p>{t('themes.build.cutout')}</p> : null}
        <FilePick id={id} label={t('themes.build.choosePicture')} icon={<IconUpload />} accept="image/png,image/jpeg,image/webp"
          status={file ? t('file.chosen', { name: file.name }) : t('file.none')}
          onFiles={([picked]) => { if (picked && !busy) { setFile(picked); setRights(false); setError(''); } }} />
        <label className="cc-theme-build-rights">
          <input type="checkbox" checked={rights} disabled={busy} onChange={(e) => setRights(e.target.checked)} />
          {t('themes.build.rights')}
        </label>
        {error ? <Alert>{error}</Alert> : null}
        <DialogActions>
          <Button isDisabled={busy} onPress={onClose}>{t('common.cancel')}</Button>
          <Button variant="primary" isPending={busy} isDisabled={!file || !rights} onPress={() => {
            if (file && rights) void onUpload(file, (err) => setError(buildError(t, err)));
          }}>{t('themes.build.upload')}</Button>
        </DialogActions>
      </div>
    </Modal>
  );
}
