/** S61 (THM-10): the school makes and reviews pictures here; publishing stays in the theme catalogue. */
import { useQuery, useQueryClient, type QueryClient } from '@tanstack/react-query';
import { useNavigate } from '@tanstack/react-router';
import { useEffect, useId, useMemo, useRef, useState, type ReactNode } from 'react';
import { v7 as uuidv7 } from 'uuid';
import * as Build from '../../../shared/contracts/themeBuilds.ts';
import { PictureManifest } from '../../../shared/themePackage/bundle.ts';
import type { ThemeReportDto } from '../../../shared/contracts/themes.ts';
import { buildPictureMinimum, SLOTS } from '../../../shared/themePackage/slots.ts';
import { reasonOf } from '../../lib/errors.ts';
import '../../../shared/i18n/areas/aiConnections.ts';
import { pickText, type MessageKey } from '../../../shared/i18n/index.ts';
import { ApiError, call, upload, urlFor } from '../../lib/api.ts';
import { isLocked, ME_KEY, type Me } from '../../lib/session.ts';
import { useI18n } from '../../lib/i18n.tsx';
import { isTrustedPictureUrl } from '../../themes/css.ts';
import { Button, buttonClass } from '../../ui/Button.tsx';
import { ConfirmDestructive, DialogActions, Modal } from '../../ui/Dialog.tsx';
import { Alert } from '../../ui/Feedback.tsx';
import { Select, TextArea } from '../../ui/Fields.tsx';
import { FilePick } from '../../ui/FilePick.tsx';
import { IconAlert, IconCheck, IconUpload } from '../../ui/icons.tsx';
import { BuildTextFields, ThemeBuildFileOptions, completeBuildTexts, trimBuildTexts } from './ThemeBuildFields.tsx';
import { buildError } from '../../modules/themeDesign/buildError.ts';
import { DesignPanel } from '../../modules/themeDesign/DesignPanel.tsx';
import { EditLook } from '../../modules/themeDesign/EditLook.tsx';
import { PictureBlock } from '../../modules/themeDesign/ThemeStages.tsx';
import { PictureSteps } from '../../modules/themeDesign/PictureSteps.tsx';
import { BuildPreview, borrowedBuildPicture, buildBase, buildPreview, ownPicture, pictureSlot } from './ThemeBuildPreview.tsx';
import { ReportView } from './Themes.tsx';
import './themeBuild.css';

const LIST = ['sensitive', 'theme-builds'] as const;
const buildKey = (id: string) => [...LIST, id];
const focusListAfterBack = new WeakSet<QueryClient>();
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

export default function ThemeBuild({ id, onSaved, guided = false, showDesign = false, openLook = false }: { id: string | undefined; onSaved: Saved; guided?: boolean; showDesign?: boolean; openLook?: boolean }) {
  const { t } = useI18n();
  const list = useQuery({ queryKey: LIST, queryFn: listBuilds, retry: false });
  const reason = list.data?.notReady;
  return (
    <section className="cc-theme-build cc-stack" aria-labelledby="theme-build-heading">
      {id ? <BuildDetail id={id} guided={guided} openLook={openLook} onSaved={onSaved} reason={reason ?? null} canMake={list.isSuccess && reason === null}>
        {list.isError ? <Alert>{buildError(t, list.error)}</Alert> : null}
      </BuildDetail> : <BuildList showDesign={showDesign} list={list.data?.builds} reason={reason ?? null}
        error={list.isError ? buildError(t, list.error) : ''} />}
    </section>
  );
}

function BuildList({ list, reason, error, showDesign }: { showDesign: boolean; list: Awaited<ReturnType<typeof listBuilds>>['builds'] | undefined; reason: Readiness | null; error: string }) {
  const { t, locale } = useI18n();
  const qc = useQueryClient();
  const navigate = useNavigate();
  const [start, setStart] = useState(showDesign);
  const [deleting, setDeleting] = useState<Build.ThemeBuildSummary | null>(null);
  const heading = useRef<HTMLHeadingElement>(null);
  const focusOnList = useRef(false);
  useEffect(() => {
    if (focusListAfterBack.delete(qc)) heading.current?.focus();
  }, [qc]);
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
              {item.teacherOwned ? <span>{t('themeDesign.teacherOwned', { name: item.ownerName ?? t('themeDesign.teacherUnknown') })}</span> : null}
              {!item.builtinCopy || item.keepsBuiltinPictures ? <span>{item.keepsBuiltinPictures ? t('themeCopy.keepsPictures') : t('themes.build.count', { ready: item.ready, total: item.total })}</span> : null}
              <div className="cc-row">
                <a className={buttonClass()} href={Build.themeBuildPath(item.id) + (item.guided ? '&guided=1' : '')} onClick={(event) => {
                  if (event.button !== 0 || event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return;
                  event.preventDefault();
                  void navigate({ to: '/admin/themes', search: { build: item.id, ...(item.guided ? { guided: '1' } : {}) } });
                }}>{t('themes.build.open', { name })}</a>
                <Button variant="danger" onPress={() => setDeleting(item)}>{t('themes.build.delete', { name })}</Button>
              </div>
            </li>
          );
        })}
      </ul> : list ? <p>{t('themes.build.empty')}</p> : !error ? <p role="status">{t('common.loading')}</p> : null}
      {start ? (
        <DesignPanel role="admin" onCancel={() => { focusOnList.current = true; setStart(false); }}
          onOpenBuild={(id) => void navigate({ to: '/admin/themes', search: { build: id, guided: '1' } })}
          onStarted={(build) => {
            if (!('package' in build)) return;
            qc.setQueryData(buildKey(build.id), build);
            void qc.invalidateQueries({ queryKey: LIST, exact: true });
            void navigate({ to: '/admin/themes', search: { build: build.id, guided: '1' } });
          }}
          more={<ThemeBuildFileOptions onCreated={(build) => {
            qc.setQueryData(buildKey(build.id), build);
            void qc.invalidateQueries({ queryKey: LIST, exact: true });
            void navigate({ to: '/admin/themes', search: { build: build.id } });
          }} />} />
      ) : <div className="cc-row">
        <Button variant="primary" onPress={() => setStart(true)}>{t('themeDesign.start')}</Button>
        <a href="/admin/ai-assistant">{t('themeDesign.assistant')}</a>
      </div>}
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
          editBuffers.get(qc)?.delete(deleting.id);
          focusOnList.current = true;
          setDeleting(null);
          void qc.invalidateQueries({ queryKey: LIST, exact: true });
        }} />
    </div>
  );
}

function PictureArea({ optional, children }: { optional: boolean | undefined; children: ReactNode }) {
  const { t } = useI18n();
  return optional ? <details className="cc-disclosure">
    <summary>{t('themeDesign.editPictures')}</summary>
    <div className="cc-stack">{children}</div>
  </details> : children;
}

function BuildDetail({ id, reason, canMake, onSaved, children, guided, openLook }: {
  id: string;
  openLook: boolean;
  guided: boolean;
  reason: Readiness | null;
  canMake: boolean;
  onSaved: Saved;
  children: ReactNode;
}) {
  const { t, locale } = useI18n();
  const qc = useQueryClient();
  const navigate = useNavigate();
  const back = () => {
    focusListAfterBack.add(qc);
    void navigate({ to: '/admin/themes', search: {} });
  };
  const key = buildKey(id);
  const [lookPending, setLookPending] = useState(false);
  const [lookOpen, setLookOpen] = useState(openLook);
  const account = adminOf(qc);
  const query = useQuery({
    queryKey: key, retry: false, refetchOnWindowFocus: false, refetchOnReconnect: false,
    queryFn: async () => {
      const next = await call(Build.getThemeBuild, { id });
      const previous = qc.getQueryData<Build.ThemeBuild>(key);
      return previous && previous.version > next.version ? previous : next;
    },
  });
  const { refetch } = query;
  const editor = query.data ? <EditLook role="admin" kind="build" id={id} startOpen={openLook} headingLevel={2}
    art={{ pictures: query.data.pictures, bandColor: query.data.bandColor, builtinCopy: query.data.builtinCopy,
      restored: PictureManifest.safeParse(query.data.package.pictures).data }} refreshToken={query.data.version}
    onSaved={() => refetch({ cancelRefetch: false })} onPending={setLookPending} onOpen={setLookOpen}
    readOnlyReason={query.data.teacherOwned ? query.data.teacherReview === 'waiting' ? 'waiting' : 'teacherOwned' : undefined} /> : null;
  const working = (query.data?.working ?? 0) > 0;
  useEffect(() => {
    if (!working && !query.isError) return;
    let timer: ReturnType<typeof setInterval> | undefined;
    const visibility = () => {
      clearInterval(timer);
      if (document.visibilityState !== 'hidden') {
        timer = setInterval(() => {
          if (document.visibilityState !== 'hidden') void refetch({ cancelRefetch: false });
        }, query.isError ? 6000 : 3000);
      }
    };
    visibility();
    document.addEventListener('visibilitychange', visibility);
    return () => { clearInterval(timer); document.removeEventListener('visibilitychange', visibility); };
  }, [working, refetch, query.isError]);
  return (
    <>
      {!query.data ? <>
        <div><Button onPress={back}>{t('themes.build.back')}</Button></div>
        <h1 id="theme-build-heading" className="cc-h1">{t('themes.build.heading')}</h1>
      </> : null}
      {children}
      {query.isError ? <Alert>{buildError(t, query.error)} <Button onPress={() => void refetch()}>{t('themeDesign.tryAgain')}</Button></Alert> : null}
      {query.data?.teacherOwned ? <div className="cc-card cc-stack">
        <h1 id="theme-build-heading" className="cc-h1">{pickText(query.data.name, locale)}</h1>
        <p>{t(query.data.teacherReview === 'waiting' ? 'themeDesign.teacherOwnedWaiting' : 'themeDesign.teacherOwned', { name: query.data.ownerName ?? t('themeDesign.teacherUnknown') })}</p>
        <p role="status">{t(`themeDesign.state.${query.data.teacherReview ?? 'making'}`)}</p>
        {editor}
        <div><Button onPress={back}>{t('common.back')}</Button></div>
      </div> : query.data && guided && !query.data.builtinCopy ? <div className="cc-card cc-stack">
        <div><Button onPress={back}>{t('common.back')}</Button></div>
        <h1 id="theme-build-heading" className="cc-h1">{t('themes.build.heading')}</h1>
        {editor}
        <PictureSteps lookPending={lookPending} editorOpen={lookOpen} data={{ ...query.data, scheme: query.data.package.scheme === 'dark' ? 'dark' : 'light',
          review: query.data.savedRevision === null ? 'making' : 'waiting' }}
          canEdit={!query.isError}
          pictureUrl={(picture, sha) => urlFor(Build.themeBuildPicture, { id, picture, sha })}
          queue={async (input) => { qc.setQueryData(key, await call(Build.makeBuildPictures, input)); }}
          save={async (version) => {
            const { theme, report } = await call(Build.saveThemeBuild, { id, version });
            if (theme) onSaved(theme.key, report);
            return Boolean(theme);
          }}
          refresh={() => query.refetch()} />
        <div><Button onPress={() => void navigate({ to: '/admin/themes', search: { build: id } })}>{t('themeDesign.editPictures')}</Button></div>
      </div> : query.data ? <BuildEditor build={query.data} reason={reason} canMake={canMake} onSaved={onSaved} onBack={back} lookEditor={editor} lookPending={lookPending} openLook={openLook}
        setBuild={(next) => {
          if (canContinueEditing(qc, account)) {
            qc.setQueryData<Build.ThemeBuild>(key, (previous) => previous && previous.version > next.version ? previous : next);
          }
        }} />
        : query.isPending ? <p role="status">{t('common.loading')}</p> : null}
    </>
  );
}

type MakePlan = {
  source: string;
  opId: string;
  pictures: Build.BuildPicture[];
  idleFirst: boolean;
  version: number;
  maker: string;
  left: Build.BuildPicturesLeft;
  limitBlock: ReturnType<typeof Build.pictureLimitBlock>;
};

const offered = (build: Build.ThemeBuild, picture: Build.BuildPicture) =>
  Build.pictureOffered(picture.id, { scheme: build.package.scheme === 'dark' ? 'dark' : 'light' });
const missing = (p: Build.BuildPicture, idle: Build.BuildPicture | undefined) =>
  !Build.pictureSettled(p) && !p.sha && p.failure !== 'uncertain' &&
  !(Build.pictureSettled(idle) && Build.poseNeedsOwnIdle(p.id, Build.usesOwnPicture(idle)));

function planPictures(build: Build.ThemeBuild, candidates: Build.BuildPicture[]) {
  let pictures = candidates.filter((p) => Build.BUILD_PICTURES.includes(p.id) && offered(build, p) && !isDerived(p.id) && !isWorking(p));
  const idle = build.pictures.find((p) => p.id === IDLE);
  const ownIdle = Build.usesOwnPicture(idle);
  const idleFirst = !!idle && !ownIdle && !Build.pictureSettled(idle) &&
    pictures.length > 1 && pictures.some((p) => Build.isMascotPose(p.id));
  pictures = pictures.filter((p) => !Build.poseNeedsOwnIdle(p.id, ownIdle));
  if (idleFirst && !pictures.includes(idle) && !isWorking(idle) && idle.failure !== 'uncertain') pictures.unshift(idle);
  return { pictures, idleFirst };
}

function canRepeat(plan: MakePlan, build: Build.ThemeBuild) {
  if (build.maker !== plan.maker || Build.picturesAvailable(build.left) < plan.pictures.length) return false;
  const current = Build.quoteBuildPictures(build.pictures.filter((p) => offered(build, p) && plan.pictures.some((a) => a.id === p.id)));
  return plan.pictures.every((confirmed) => current.some((p) => Build.samePictureQuote(confirmed, p)));
}

type Edits = {
  texts?: { value: Build.BuildTexts; was: Build.BuildTexts };
  notes: Record<string, { value: string; was: string }>;
};

const emptyEdits = (): Edits => ({ notes: {} });
const editBuffers = new WeakMap<QueryClient, Map<string, Edits>>();
const adminOf = (qc: QueryClient) => {
  const me = qc.getQueryData<Me | null>(ME_KEY);
  return me?.role === 'admin' ? me.id : undefined;
};
const canContinueEditing = (qc: QueryClient, account: string | undefined) =>
  adminOf(qc) === account && !isLocked(qc.getQueryData<Me | null>(ME_KEY) ?? null);

// Keep only this tab's unsubmitted inputs across a PIN lock or a visit to the list. Never put
// them in browser storage or in the server-data cache; sign-out or an account change drops them.
function retainEdits(qc: QueryClient, account: string | undefined, id: string, edits: Edits) {
  if (account === undefined || adminOf(qc) !== account) return;
  let buffers = editBuffers.get(qc);
  if (!buffers) {
    buffers = new Map();
    editBuffers.set(qc, buffers);
    const unsubscribe = qc.getQueryCache().subscribe(() => {
      if (adminOf(qc) === account) return;
      editBuffers.delete(qc);
      unsubscribe();
    });
  }
  if (edits.texts || Object.keys(edits.notes).length) buffers.set(id, edits);
  else buffers.delete(id);
}

type Feedback = { text: string; n: number; kind: 'danger' | 'success' };
function ActionFeedback({ feedback }: { feedback?: Feedback | undefined }) {
  return <div role="status" aria-atomic="true" className={feedback ? `cc-alert cc-alert--${feedback.kind}` : 'cc-visually-hidden'}>
    {feedback ? <>{feedback.kind === 'success' ? <IconCheck /> : <IconAlert />}<div key={feedback.n}>{feedback.text}</div></> : null}
  </div>;
}

function BuildEditor({ build, setBuild, canMake, reason, onSaved, onBack, lookEditor, lookPending, openLook }: {
  build: Build.ThemeBuild;
  lookEditor: ReactNode;
  lookPending: boolean;
  openLook: boolean;
  setBuild: (build: Build.ThemeBuild) => void;
  canMake: boolean;
  reason: Readiness | null;
  onSaved: Saved;
  onBack: () => void;
}) {
  const { t, locale } = useI18n();
  const { id } = build;
  const heading = useRef<HTMLHeadingElement>(null);
  // A directly opened look editor focuses its own heading.
  useEffect(() => { if (!openLook) heading.current?.focus({ preventScroll: true }); }, [openLook]);
  const qc = useQueryClient();
  const account = adminOf(qc);
  const [edits, setEdits] = useState(() => editBuffers.get(qc)?.get(id) ?? emptyEdits());
  const editsRef = useRef(edits);
  const changeEdits = (next: Edits) => {
    editsRef.current = next;
    retainEdits(qc, account, id, next);
    setEdits(next);
  };
  const texts = edits.texts?.value ?? build.texts;
  const textDirty = edits.texts !== undefined;
  const dirty = textDirty || Object.keys(edits.notes).length > 0;
  useEffect(() => {
    if (!dirty) return;
    const warn = (event: BeforeUnloadEvent) => { event.preventDefault(); event.returnValue = ''; };
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [dirty]);
  const [busy, setBusy] = useState(false);
  const locked = useRef(false);
  const [feedback, setFeedback] = useState<Partial<Record<string, Feedback>>>({});
  const [report, setReport] = useState<ThemeReportDto | null>(null);
  const [textsConflict, setTextsConflict] = useState(false);
  const [replace, setReplace] = useState<number | null>(null);
  const [plan, setPlan] = useState<MakePlan | null>(null);
  const [lostReply, setRetry] = useState<MakePlan | null>(null);
  // Keep the original operation ID while its request could still be repeated. A newly
  // confirmed plan will be a separate paid operation, never an automatic retry.
  const retry = lostReply && canRepeat(lostReply, build) ? lostReply : null;
  const [uploading, setUploading] = useState<string | null>(null);
  const [idleRequested, setIdleRequested] = useState(false);
  const base = useMemo(() => buildBase(build.package), [build.package]);
  const scheme = build.package.scheme === 'dark' ? 'dark' : 'light';
  const pictures = useMemo(() => build.pictures.filter((p) => Build.pictureOffered(p.id, { scheme })), [build.pictures, scheme]);
  const restored = useMemo(() => PictureManifest.safeParse(build.package.pictures).data, [build.package.pictures]);
  const fallback = useMemo(() => restored ? buildBase({ ...build.package, pictures: undefined }) : null, [build.package, restored]);
  const preview = useMemo(() => base ? buildPreview(base, id, pictures, build.bandColor, fallback, undefined, false, build.copyMotion, restored) : null,
    [base, id, pictures, build.bandColor, fallback, build.copyMotion, restored]);
  const mascot = Build.buildMascotPlan((id) => pictures.some((p) => p.id === id && p.choice === 'own' && p.sha));
  const idle = pictures.find((p) => p.id === IDLE);
  const missingPicture = (p: Build.BuildPicture) => missing(p, idle);
  const refused = build.working ? [] : pictures.filter((p) => p.state === 'failed' && !Build.pictureSettled(p) && p.failure !== 'cancelled');
  const available = Build.picturesAvailable(build.left);
  const makerReady = canMake && build.maker !== null;

  const say = (source: string, text: string, kind: Feedback['kind'] = 'danger') =>
    setFeedback((prev) => ({ ...prev, [source]: { text, kind, n: (prev[source]?.n ?? 0) + 1 } }));
  const run = async (source: string, action: () => Promise<void>, onError = (err: unknown) => say(source, buildError(t, err))) => {
    if (locked.current) return;
    locked.current = true;
    setBusy(true);
    setFeedback((prev) => ({ ...prev, [source]: undefined }));
    try { await action(); } catch (err) { onError(err); } finally {
      locked.current = false;
      setBusy(false);
    }
  };
  const refresh = async () => {
    const next = await call(Build.getThemeBuild, { id });
    setBuild(next);
    const cached = qc.getQueryData<Build.ThemeBuild>(buildKey(id));
    return cached && cached.version > next.version ? cached : next;
  };
  const updatePicture = (picture: string, fields: { note?: string; choice?: Build.BuildPicture['choice'] }) => {
    const source = `${picture}:${fields.note === undefined ? 'choice' : 'note'}`;
    return run(source, async () => {
      const was = fields.note === undefined ? undefined : editsRef.current.notes[picture]?.was;
      setBuild(await call(Build.updateBuildPicture, { id, picture, ...fields, ...(was === undefined ? {} : { was }) }));
      if (fields.note !== undefined) {
        const { [picture]: _saved, ...notes } = editsRef.current.notes;
        changeEdits({ ...editsRef.current, notes });
      }
      say(source, t('common.saved'), 'success');
    });
  };

  const makeBlock = (source: string, candidates: Build.BuildPicture[]) => {
    if (busy) return 'busy';
    if (dirty || lookPending) return 'unsaved';
    if (!makerReady) return 'connection';
    if (Build.poseNeedsOwnIdle(source, Build.usesOwnPicture(idle))) return 'ownIdle';
    if (retry) return retry.source === source ? null : 'retry';
    if (!available) return 'limit';
    const plan = planPictures(build, candidates);
    if (plan.pictures.length) return null;
    return candidates.some(isWorking) ? 'working' : plan.idleFirst ? 'mascot' : 'nothing';
  };
  const makeButton = (source: string, candidates: Build.BuildPicture[], label: string, name?: string) => {
    const reason = makeBlock(source, candidates);
    const hintId = reason ? `theme-build-make-${source}-why` : undefined;
    return <>
      <Button aria-disabled={reason !== null} aria-describedby={hintId} aria-label={name}
        onPress={({ target }) => ask(source, candidates, target)}>{label}</Button>
      {reason ? <span id={hintId} className="cc-muted">{reason === 'limit'
        ? <PictureBlock reason={Build.pictureLimitBlock(build.left, 1) ?? 'build'} />
        : reason === 'ownIdle' ? t('themeCopy.poseNeedsOwnIdle') : t(`themes.build.makeBlock.${reason}`)}</span> : null}
    </>;
  };
  const ask = (source: string, candidates: Build.BuildPicture[], trigger: Element) => {
    if (makeBlock(source, candidates) || build.maker === null) return;
    // React Aria restores focus to the element focused before the dialog opened.
    if (trigger instanceof HTMLElement) trigger.focus();
    if (retry) {
      setPlan(retry);
      return;
    }
    const { pictures, idleFirst } = planPictures(build, candidates);
    setPlan({ source, opId: uuidv7(), pictures: Build.quoteBuildPictures(pictures.slice(0, available)), idleFirst,
      version: build.version, maker: build.maker, left: build.left, limitBlock: Build.pictureLimitBlock(build.left, pictures.length) });
  };
  const confirm = () => {
    if (locked.current || !plan || !makerReady || dirty || lookPending) return;
    let request = plan;
    const send = (current: MakePlan) => call(Build.makeBuildPictures, {
      id, pictures: current.pictures.map((p) => p.id), opId: current.opId, version: current.version, maker: current.maker,
    });
    void run(plan.source, async () => {
      try {
        setBuild(await send(request));
      } catch (error) {
        const reason = reasonOf(error);
        if (reason !== 'BUILD_CHANGED' && reason !== 'BUILD_LIMIT_CHANGED' && reason !== 'BUILD_MAKER_CHANGED') throw error;
        if (!canContinueEditing(qc, account)) throw error;
        const current = await refresh().catch(() => null);
        if (!canContinueEditing(qc, account)) throw error;
        if (reason === 'BUILD_MAKER_CHANGED' || (current && current.maker !== request.maker)) {
          void qc.invalidateQueries({ queryKey: LIST, exact: true });
        }
        if (reason !== 'BUILD_CHANGED' || !current || !canRepeat(request, current)) throw error;
        request = { ...request, version: current.version };
        try {
          setBuild(await send(request));
        } catch (retryError) {
          if (['BUILD_CHANGED', 'BUILD_LIMIT_CHANGED', 'BUILD_MAKER_CHANGED'].includes(reasonOf(retryError) ?? '')) {
            if (canContinueEditing(qc, account)) await refresh().catch(() => null);
          }
          throw retryError;
        }
      }
      setRetry(null);
      if (request.pictures.some((p) => p.id === IDLE)) setIdleRequested(true);
    }, (err) => {
      // A lost reply (including an upstream 5xx) does not tell us whether the server accepted the job.
      setRetry(!(err instanceof ApiError) || err.status >= 500 ? request : null);
      say(request.source, buildError(t, err));
    }).finally(() => setPlan(null));
  };
  const saveDraft = (revision?: number) => {
    if (dirty || lookPending || build.working > 0) return;
    void run('draft', async () => {
      setReport(null);
      const result = await call(Build.saveThemeBuild, { id, version: build.version, ...(revision === undefined ? {} : { replace: revision }) });
      setReplace(null);
      if (result.theme) onSaved(result.theme.key, result.report);
      else setReport(result.report);
    }, (err) => {
      const next = err instanceof ApiError && err.status === 409
        ? (err.details as { revision?: unknown } | null)?.revision : undefined;
      if (reasonOf(err) === 'THEME_REVISION_CHANGED' && typeof next === 'number' && Number.isInteger(next)) setReplace(next);
      else {
        setReplace(null);
        say('draft', buildError(t, err));
      }
    });
  };
  const feedbackAt = (source: string) => <>
    <ActionFeedback feedback={feedback[source]} />
    {retry?.source === source ? <p>{t('themes.build.retryHint')}</p> : null}
  </>;

  return (
    <>
      <div><Button onPress={onBack}>{t('themes.build.back')}</Button></div>
      <h1 id="theme-build-heading" ref={heading} tabIndex={-1} className="cc-h1">{pickText(build.name, locale)}</h1>
      <p>{t('themes.build.retention')}</p>
      {build.olderThanDraft ? <Alert kind="warning">{t('themes.build.olderThanDraft')}</Alert> : null}
      {build.package.pictures ? <p>{t('themes.build.resumed')}</p> : null}
      {reason && !build.builtinCopy ? <ReadinessNotice reason={reason} /> : null}
      {lookEditor}
      <div className="cc-card cc-stack">
        <div role="status">
          {build.builtinCopy ? (build.keepsBuiltinPictures ? <p>{t('themeCopy.keepsPictures')}</p> : null) : <>
            <p>{t('themes.build.count', { ready: build.ready, total: build.total })}</p>
            <p>{t('themes.build.left', { today: build.left.today, month: build.left.month, build: build.left.build })}</p>
          </>}
          {build.working ? <p>{t('themes.build.working', { count: build.working })}</p> : null}
          {refused.length ? <p>{t('themes.build.refusedBatch', { count: refused.length })}</p> : null}
        </div>
        <div className="cc-row">
          {!build.builtinCopy ? makeButton('all', pictures.filter(missingPicture), t('themes.build.makeAll')) : null}
          {!build.builtinCopy || build.working ? <Button aria-disabled={busy || !build.working} onPress={() => {
            if (build.working) void run('all', async () => { setBuild(await call(Build.cancelBuildPictures, { id })); });
          }}>{t('themes.build.stop')}</Button> : null}
          <a href="#theme-build-preview" className={buttonClass()}>{t('themes.build.preview')}</a>
          <Button variant="primary" aria-disabled={busy || build.working > 0 || dirty || lookPending} onPress={({ target }) => {
            if (target instanceof HTMLElement) target.focus();
            saveDraft();
          }}>{t('themes.import.saveDraft')}</Button>
        </div>
        {refused.length ? <ul className="cc-row">
          {refused.map((p) => <li key={p.id}><a href={`#build-picture-${p.id}`} className={buttonClass()}>
            {t('themes.build.reviewRefused', { picture: pictureName(t, p.id) })}
          </a></li>)}
        </ul> : null}
        <div role="status">{dirty ? <p>{t('themes.build.unsaved')}</p> : null}</div>
        {build.working ? <p>{t('themes.build.stopHint')}</p> : null}
        {feedbackAt('all')}
        {feedbackAt('draft')}
        {report ? <ReportView report={report} build /> : null}
      </div>
      <PictureArea optional={build.builtinCopy}>
      <form className="cc-card cc-stack" onSubmit={(e) => {
        e.preventDefault();
        if (busy || !edits.texts) return;
        if (!completeBuildTexts(texts)) {
          say('texts', t('themes.build.required'));
          return;
        }
        const { value, was } = edits.texts;
        void run('texts', async () => {
          setBuild(await call(Build.updateThemeBuild, { id, texts: trimBuildTexts(value), was }));
          changeEdits({ notes: editsRef.current.notes });
          setTextsConflict(false);
          say('texts', t('common.saved'), 'success');
        }, (error) => {
          if (reasonOf(error) === 'BUILD_TEXTS_CHANGED') setTextsConflict(true);
          say('texts', buildError(t, error));
        });
      }}>
        <BuildTextFields texts={texts} onChange={(value) => {
          const was = edits.texts?.was ?? build.texts;
          const changed = value.mascot !== build.texts.mascot || value.scene !== build.texts.scene || value.style !== build.texts.style;
          changeEdits({ notes: edits.notes, ...(changed ? { texts: { value, was } } : {}) });
        }} disabled={busy} heading="h2" />
        <div><Button id="theme-build-save-texts" type="submit" aria-disabled={busy || !textDirty}>{t('themes.build.saveTexts')}</Button></div>
        {feedbackAt('texts')}
        {textsConflict ? <div><Button aria-disabled={busy} onPress={() => void run('texts', async () => {
          await refresh();
          document.getElementById('theme-build-save-texts')?.focus();
          changeEdits({ notes: editsRef.current.notes });
          setTextsConflict(false);
        })}>{t('themes.build.loadTexts')}</Button></div> : null}
      </form>
      {GROUPS.map((group) => {
        const items = pictures.filter((p) => Build.BUILD_PICTURES.includes(p.id) && groupOf(p.id) === group);
        const candidates = items.filter(missingPicture);
        if (!items.length) return null;
        const label = t(`themes.build.group.${group}`);
        return (
          <section key={group} className="cc-stack" aria-labelledby={`theme-build-${group}`}>
            <h2 id={`theme-build-${group}`} className="cc-h2">{label}</h2>
            {!build.builtinCopy && group === 'mascot' && idleRequested && Build.usesOwnPicture(idle)
              ? <p>{t('themes.build.idleReview')}</p> : null}
            {!build.builtinCopy ? <div className="cc-row">{makeButton(group, candidates, t('themes.build.makeGroup', { group: label }))}</div> : null}
            {feedbackAt(group)}
            <div className="cc-theme-build-grid">
              {items.map((picture) => {
                const own = ownPicture(id, picture);
                const borrowed = borrowedBuildPicture(build.builtinCopy ? fallback ?? base : base, picture.id, fallback, restored);
                const url = picture.choice === 'own' ? own : picture.choice === 'base' && borrowed && isTrustedPictureUrl(borrowed) ? borrowed : undefined;
                const derived = isDerived(picture.id);
                const slot = pictureSlot(picture.id)?.slot;
                const failure = Build.pictureSettled(picture) ? null :
                  picture.failure === 'unusable' && slot && SLOTS[slot].kind !== 'cutout' ? 'unusableFull' : picture.failure;
                const automatic = picture.choice === 'base' && !picture.baseChosen;
                const name = pictureName(t, picture.id);
                const note = edits.notes[picture.id]?.value ?? picture.note;
                const unsavedNoteId = edits.notes[picture.id] === undefined ? undefined : `build-picture-${picture.id}-unsaved`;
                const makeLabel = t(picture.attempts || picture.sha ? 'themes.build.tryAgain' : 'themes.build.make');
                const named = (action: string) => t('themes.build.pictureAction', { action, picture: name });
                return (
                  <article key={picture.id} className="cc-card cc-stack" aria-labelledby={`build-picture-${picture.id}`}>
                    <h3 id={`build-picture-${picture.id}`} className="cc-h3" tabIndex={-1}>{name}</h3>
                    {slot ? <p className="cc-muted">{t(`themes.build.where.${slot}`)}</p> : null}
                    {url ? <div className="cc-theme-build-image" data-theme={preview?.key}>
                      <img src={url} alt={name} loading="lazy" decoding="async" />
                    </div> : <p>{t('themes.build.noPicture')}</p>}
                    <div role="status">
                      <p>{t(picture.baseChosen && picture.state !== 'queued' && picture.state !== 'making' ? 'themes.build.choice.base' : `themes.build.state.${picture.state}`)}</p>
                      {failure ? <p>{t(`themes.build.failure.${failure}`)}</p> : null}
                    </div>
                    {picture.repeatedRefusal && !Build.pictureSettled(picture) ? <p>{t(Build.pictureTakesExtraWords(picture.id)
                      ? 'themes.build.repeatedRefusal' : 'themes.build.repeatedTextureRefusal')}</p> : null}
                    {derived ? <p>{t('themes.build.derived')}</p> : null}
                    {picture.refusedFile ? <figure className="cc-theme-build-image">
                      <img src={urlFor(Build.refusedBuildPicture, { id, picture: picture.id, file: picture.refusedFile })}
                        alt={t('themes.build.refusedPicture')} loading="lazy" decoding="async" />
                      <figcaption>{t('themes.build.refusedPicture')}</figcaption>
                    </figure> : null}
                    <div className="cc-row">
                      {!derived && (!build.builtinCopy || makerReady) ? makeButton(picture.id, [picture], makeLabel, named(makeLabel)) : null}
                      <Button aria-disabled={busy || isWorking(picture)} aria-label={named(t('themes.build.upload'))} onPress={({ target }) => {
                        if (busy || isWorking(picture)) return;
                        if (target instanceof HTMLElement) target.focus();
                        setUploading(picture.id);
                      }}>{t('themes.build.upload')}</Button>
                    </div>
                    {unsavedNoteId ? <p id={unsavedNoteId}>{t('themes.build.unsavedNote')}</p> : null}
                    {feedbackAt(picture.id)}
                    <Select label={named(t('themes.build.choice'))} value={automatic ? 'default' : picture.choice}
                      description={t(automatic ? 'themes.build.choice.default' : `themes.build.choice.${picture.choice}`)} descriptionWhenCut items={[
                        ...(automatic ? [{ id: 'default', label: t('themes.build.choice.default'), disabled: true }] : []),
                        ...Build.BUILD_CHOICES.map((choice) => ({
                          id: choice, label: t(`themes.build.choice.${choice}`), disabled: choice === 'own' && !own,
                        })),
                      ]} onChange={(choice) => {
                        if (choice === 'own' || choice === 'base' || choice === 'none') void updatePicture(picture.id, { choice });
                      }} />
                    {feedbackAt(`${picture.id}:choice`)}
                    {Build.pictureTakesExtraWords(picture.id) ? <details className="cc-theme-build-prompt">
                      <summary>{named(t('themes.build.note'))}</summary>
                      <TextArea label={named(t('themes.build.note'))} rows={2} maxLength={Build.BUILD_TEXT_LIMITS.note}
                        isReadOnly={busy} value={note} onChange={(value) => {
                          const { [picture.id]: previous, ...notes } = edits.notes;
                          if (value !== picture.note) notes[picture.id] = { value, was: previous?.was ?? picture.note };
                          changeEdits({ ...edits, notes });
                        }} />
                      <div><Button aria-disabled={busy || edits.notes[picture.id] === undefined} aria-label={named(t('themes.build.saveNote'))} onPress={() => {
                        if (edits.notes[picture.id] !== undefined) void updatePicture(picture.id, { note: note.trim() });
                      }}>{t('themes.build.saveNote')}</Button></div>
                      {feedbackAt(`${picture.id}:note`)}
                      {unsavedNoteId ? <div><Button aria-disabled={busy} onPress={() => void run(`${picture.id}:note`, async () => {
                        await refresh();
                        const { [picture.id]: _discarded, ...notes } = editsRef.current.notes;
                        changeEdits({ ...editsRef.current, notes });
                      })}>{t('themes.build.loadNote')}</Button></div> : null}
                      <Prompt text={picture.prompt} name={name} />
                    </details> : !derived ? <Prompt text={picture.prompt} name={name} /> : null}
                  </article>
                );
              })}
            </div>
          </section>
        );
      })}
      </PictureArea>
      <div className="cc-stack" id="theme-build-preview" tabIndex={-1}>
        {mascot.reusesIdle || mascot.usesBase ? <p>{t(mascot.reusesIdle ? 'themes.issue.BUILD_REUSE_IDLE_MASCOT' : 'themes.issue.BUILD_PARTIAL_MASCOT')}</p> : null}
        <BuildPreview definition={preview} />
      </div>
      <Modal isOpen={plan !== null} onOpenChange={(open) => { if (!open && !locked.current) setPlan(null); }}
        title={t('themes.build.confirm')} dismissable={!busy}>
        {plan ? <div className="cc-stack cc-theme-build-dialog">
          <p>{t('themes.build.cost', { count: plan.pictures.length })}</p>
          <p>{t('themes.build.left', { today: plan.left.today, month: plan.left.month, build: plan.left.build })}</p>
          {plan.limitBlock ? <><p>{t('themes.build.over', { count: plan.pictures.length })}</p>
            <p><PictureBlock reason={plan.limitBlock} /></p></> : null}
          {retry ? <p>{t('themes.build.retryCost')}</p> : null}
          {plan.idleFirst ? <p>{t('themes.build.idleFirst')}</p> : null}
          {plan.pictures.some((p) => p.reference === 'missing') ? <ul className="cc-stack">
            {plan.pictures.filter((p) => p.reference === 'missing').map((p) => <li key={p.id}>
              {t(p.id === 'counter.filled' ? 'themes.build.noCounterReference' : 'themes.build.noMascotReference',
                { picture: pictureName(t, p.id) })}
            </li>)}
          </ul> : null}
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
            <Button variant="primary" isPending={busy} isDisabled={!makerReady || dirty} onPress={confirm}>{t('themes.build.make')}</Button>
          </DialogActions>
        </div> : null}
      </Modal>
      <Modal isOpen={replace !== null} onOpenChange={(open) => { if (!open && !locked.current) setReplace(null); }}
        title={t('themes.build.replace')} dismissable={!busy}>
        <div className="cc-stack cc-theme-build-dialog">
          <p>{t('themes.build.error.THEME_REVISION_CHANGED')}</p>
          <p role="status">{t('themes.build.replaceRevision', { revision: replace ?? 0 })}</p>
          <DialogActions>
            <Button autoFocus isDisabled={busy} onPress={() => setReplace(null)}>{t('common.cancel')}</Button>
            <Button variant="danger" isPending={busy} onPress={() => { if (replace !== null) saveDraft(replace); }}>{t('themes.build.replace')}</Button>
          </DialogActions>
        </div>
      </Modal>
      {uploading ? <PictureUpload key={uploading} picture={uploading} name={pictureName(t, uploading)} busy={busy}
        onClose={() => setUploading(null)} onUpload={(file, onError) => run(uploading, async () => {
          setBuild(await upload(Build.uploadBuildPicture, { id, picture: uploading, rights: 'yes' }, file));
          say(uploading, t('common.saved'), 'success');
          setUploading(null);
        }, onError)} /> : null}
    </>
  );
}

function Prompt({ text, name }: { text: string | null; name: string }) {
  const { t } = useI18n();
  return <details className="cc-theme-build-prompt">
    <summary aria-label={t('themes.build.pictureAction', { action: t('themes.build.prompt'), picture: name })}>{t('themes.build.prompt')}</summary>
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
  const [feedback, setFeedback] = useState<Feedback>();
  return (
    <Modal isOpen onOpenChange={(open) => { if (!open && !busy) onClose(); }} dismissable={!busy}
      title={t('themes.build.uploadFor', { picture: name })}>
      <div className="cc-stack cc-theme-build-dialog">
        <p>{t('themes.build.minimum', { w, h })}</p>
        <p>{t('themes.build.uploadLimits')}</p>
        {kind === 'cutout' ? <p>{t('themes.build.cutout')}</p> : null}
        <FilePick id={id} label={t('themes.build.choosePicture')} icon={<IconUpload />} accept="image/png,image/jpeg,image/webp"
          status={file ? t('file.chosen', { name: file.name }) : t('file.none')}
          onFiles={([picked]) => { if (picked && !busy) { setFile(picked); setRights(false); setFeedback(undefined); } }} />
        <label className="cc-theme-build-rights">
          <input type="checkbox" checked={rights} disabled={busy} onChange={(e) => setRights(e.target.checked)} />
          {t('themes.build.rights')}
        </label>
        <ActionFeedback feedback={feedback} />
        <DialogActions>
          <Button isDisabled={busy} onPress={onClose}>{t('common.cancel')}</Button>
          <Button variant="primary" isPending={busy} isDisabled={!file || !rights} onPress={() => {
            if (file && rights) void onUpload(file, (err) => setFeedback((previous) => ({ text: buildError(t, err), kind: 'danger', n: (previous?.n ?? 0) + 1 })));
          }}>{t('themes.build.upload')}</Button>
        </DialogActions>
      </div>
    </Modal>
  );
}
