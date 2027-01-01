import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useNavigate } from '@tanstack/react-router';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import * as B from '../../../shared/contracts/themeBuilds.ts';
import { THEME_KEYS, themeLabelKey } from '../../../shared/themes.ts';
import { ThemePreview } from '../../ui/ThemePreview.tsx';
import { CopyThemeButton } from './CopyThemeButton.tsx';
import { pickText } from '../../../shared/i18n/index.ts';
import { call, urlFor } from '../../lib/api.ts';
import { buildError } from './buildError.ts';
import { useI18n } from '../../lib/i18n.tsx';
import { Button } from '../../ui/Button.tsx';
import { Alert } from '../../ui/Feedback.tsx';
import { InlineConfirmButton } from '../../ui/InlineConfirm.tsx';
import { Select, TextArea } from '../../ui/Fields.tsx';
import { DesignPanel } from './DesignPanel.tsx';
import { useDesignAvailability } from './useDesignAvailability.ts';
import { EditLook } from './EditLook.tsx';
import { PictureAllowance, pictureLabel } from './ThemeStages.tsx';
import { PictureFailures, PictureSteps } from './PictureSteps.tsx';

const listKey = ['sensitive', 'teacher-theme-builds'] as const;
const buildKey = (id: string) => [...listKey, id];

const pictureUrl = (id: string, picture: string, sha: string) => urlFor(B.teacherBuildPicture, { id, picture, sha });

function PictureGallery({ build }: { build: B.TeacherBuild }) {
  const { t } = useI18n();
  const [open, setOpen] = useState(false);
  const shown = new Map(build.pictures.map((p) => [p.id, p]));
  const own = (id: string) => shown.get(id)?.choice === 'own' && Boolean(shown.get(id)?.sha);
  const mascot = B.buildMascotPlan(own);
  const savedBase = build.savedOwnMascot === false;
  const pictures = build.pictures.flatMap(({ id, choice, sha }) => {
    if (!id.startsWith('mascot.')) return sha && choice === 'own' ? [{ id, source: id, sha }] : [];
    const source = savedBase ? null : mascot.source(id);
    const digest = source && own(source) ? shown.get(source)?.sha : null;
    return source && digest ? [{ id, source, sha: digest }] : [];
  });
  const baseMascot = mascot.usesBase || savedBase && build.pictures.some((p) => p.id.startsWith('mascot.') && own(p.id));
  if (!pictures.length && !baseMascot) return null;
  return <details className="cc-disclosure" onToggle={(event) => setOpen(event.currentTarget.open)}>
    <summary>{t('themeDesign.finishedPictures')}</summary>
    {open && baseMascot ? <p>{t('themes.issue.BUILD_PARTIAL_MASCOT')}</p> : null}
    {open && !savedBase && mascot.reusesIdle ? <p>{t('themes.issue.BUILD_REUSE_IDLE_MASCOT')}</p> : null}
    {open && pictures.length ? <ul style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 9rem), 1fr))', gap: '0.75rem' }}>
      {pictures.map(({ id, source, sha }) => <li key={id}><figure style={{ margin: 0 }}>
        <img src={pictureUrl(build.id, source, sha)} alt="" loading="lazy" style={{ width: '100%', height: '8rem', objectFit: 'contain' }} />
        <figcaption>{pictureLabel(t, id)}</figcaption>
      </figure></li>)}
    </ul> : null}
  </details>;
}

function remakeNeeds(build: B.TeacherBuild, picture: string) {
  if (build.builtinCopy) return 1;
  const selected = build.pictures.find((p) => p.id === picture);
  if (!selected?.sha && !B.pictureSettled(selected)) return 1;
  const pictures = picture === 'mascot.idle' ? build.pictures.map((p) => p.id === picture ? { ...p, choice: 'own' as const, baseChosen: undefined } : p) : build.pictures;
  const { other, mascotDone } = B.guidedPictures(pictures, build.look);
  return 1 + other.length + Number(!mascotDone && picture !== 'mascot.idle');
}

export function PictureChanges({ build, refresh, update, disabled, lookPending = false, showEditor = true, steps }: {
  build: B.TeacherBuild; refresh: () => Promise<unknown>; update: (next: B.TeacherBuild) => void;
  disabled: boolean; lookPending?: boolean; showEditor?: boolean; steps?: (dirty: boolean, busy: boolean) => ReactNode;
}) {
  const { t } = useI18n();
  const [picture, setPicture] = useState('mascot.idle');
  const [edits, setEdits] = useState<Record<string, { note: string; was: string }>>({});
  const edit = edits[picture];
  const clearEdit = (id: string) => setEdits(({ [id]: _removed, ...rest }) => rest);
  const [message, setMessage] = useState('');
  const [busy, setBusy] = useState(false);
  const locked = useRef(false);
  const payment = useRef<{ key: string; opId: string } | null>(null);
  const saved = build.pictures.find((p) => p.id === picture);
  const stored = saved?.note ?? '';
  const note = edit?.note ?? stored;
  const takesWords = B.pictureTakesExtraWords(picture);
  const dirty = takesWords && Boolean(edit && note.trim() !== stored);
  const conflict = Boolean(dirty && edit?.was !== stored);
  const needed = remakeNeeds(build, picture);
  const limit = B.pictureLimitBlock(build.left, needed);
  const idle = build.pictures.find((p) => p.id === 'mascot.idle');
  const idleLeftOut = B.pictureSettled(idle);
  const needsOwnIdle = build.builtinCopy && B.copyPoseNeedsOwnIdle(picture, idle?.choice === 'own' && Boolean(idle.sha));
  const blockedPose = needsOwnIdle || B.poseSkipped(picture, idleLeftOut ? 'none' : idle?.choice);
  const basePose = idleLeftOut && build.pictures.some((p) => B.poseSkipped(p.id, 'none') && p.choice !== 'none');
  const anyDirty = build.pictures.some((p) => edits[p.id] && edits[p.id]!.note.trim() !== (p.note ?? ''));
  useEffect(() => {
    // Only a changed stored value can acknowledge a lost reply. Keep the request's error.
    const applied = build.pictures.filter((p) => {
      const draft = edits[p.id];
      return draft && draft.was !== (p.note ?? '') && draft.note.trim() === (p.note ?? '');
    });
    if (applied.length) setEdits((current) => Object.fromEntries(Object.entries(current)
      .filter(([id, draft]) => !applied.some((p) => p.id === id && edits[id] === draft))));
  }, [build.pictures, edits]);
  const unavailable = disabled || busy || Boolean(build.working);
  const payPending = dirty || Boolean(build.builtinCopy && (lookPending || anyDirty));
  const change = async (action: 'note' | 'base' | 'none' | 'own' | 'pay') => {
    if (locked.current || unavailable || action === 'pay' && (payPending || limit || conflict || blockedPose)) return;
    locked.current = true;
    setBusy(true);
    setMessage('');
    try {
      const choice = action === 'base' || action === 'none' || action === 'own' ? action : undefined;
      if (choice || dirty) {
        const current = await call(B.teacherUpdateBuildPicture, { id: build.id, picture,
          ...(dirty ? { note: note.trim(), was: edit?.was } : {}), ...(choice ? { choice } : {}) });
        update(current);
        if (dirty) clearEdit(picture);
      }
      if (action === 'pay') {
        if (!build.maker) return;
        const key = JSON.stringify([picture, build.version, build.maker]);
        const opId = payment.current?.key === key ? payment.current.opId : crypto.randomUUID();
        payment.current = { key, opId };
        update(await call(B.teacherMakeBuildPictures, { id: build.id, version: build.version, maker: build.maker, pictures: [picture], opId }));
      } else setMessage(t('common.saved'));
    } catch (err) { setMessage(buildError(t, err, true)); }
    finally {
      try { await refresh(); } finally { locked.current = false; setBusy(false); }
    }
  };
  return <>
    {steps?.(showEditor && anyDirty, busy)}
    {basePose ? <p>{t('themeDesign.baseMascotElsewhere')}</p> : null}
    {showEditor ? <details className="cc-disclosure">
    <summary>{t('themeDesign.editPictures')}</summary>
    <div className="cc-stack">
      <Select label={t('themeDesign.editPictures')} value={picture}
        items={B.paidThemePictures(build.look).map((id) => ({ id, label: pictureLabel(t, id) }))}
        onChange={(id) => { if (!locked.current) { setPicture(id); setMessage(''); } }} />
      {takesWords ? <TextArea label={t('themeDesign.pictureNote')} description={t('themeDesign.noNames')} value={note} isReadOnly={unavailable} onChange={(value) => {
        setEdits((current) => ({ ...current, [picture]: { note: value, was: edit?.was ?? stored } }));
      }} maxLength={B.BUILD_TEXT_LIMITS.note} rows={2} /> : null}
      <div className="cc-row">
        {takesWords ? <Button isDisabled={unavailable || !dirty} onPress={() => void change('note')}>{t('common.save')}</Button> : null}
        {dirty ? <Button isDisabled={busy} onPress={() => { clearEdit(picture); setMessage(''); }}>
          {t('themeDesign.discardWords')}
        </Button> : null}
        {build.builtinCopy ? <Button isDisabled={unavailable || saved?.baseChosen} onPress={() => void change('base')}>{t('themes.build.choice.base')}</Button> : null}
        <Button isDisabled={unavailable} onPress={() => void change('none')}>{t('themeDesign.noPicture')}</Button>
        <Button isDisabled={unavailable || !saved?.sha} onPress={() => void change('own')}>{t('themeDesign.keepPicture')}</Button>
      </div>
      <PictureAllowance left={build.left} />
      {build.maker && limit ? <p>{needed > 1 && !B.pictureLimitBlock(build.left, 1) ? t('themeDesign.remakePictureNeedsRoom') + ' ' : ''}{t(`themeDesign.blocked.${limit}`)}</p> : null}
      {conflict ? <p>{t('themeDesign.wordsChanged')}</p> : null}
      {blockedPose ? <p>{t(needsOwnIdle ? 'themeCopy.poseNeedsOwnIdle' : 'themeDesign.poseNeedsMascot')}</p> : null}
      {!dirty && saved?.prompt ? <details className="cc-theme-build-prompt">
        <summary>{t('themes.build.prompt')}</summary><pre>{saved.prompt}</pre>
      </details> : null}
      {build.builtinCopy && payPending ? <p>{t(lookPending ? 'themeDesign.fixLookFirst' : 'themeDesign.saveWordsFirst')}</p> : null}
      <div><Button isDisabled={unavailable || !build.maker || Boolean(limit) || payPending || conflict || blockedPose}
        onPress={() => void change('pay')}>{t(build.builtinCopy ? 'themeCopy.replaceOne' : 'themeDesign.retryOne')}</Button></div>
      {message ? <p role="status">{message}</p> : null}
    </div>
    </details> : null}
  </>;
}

export function separateSendButton(build: Pick<B.TeacherBuild, 'review' | 'pictures' | 'look' | 'working'>, picturesOff = false) {
  const guided = B.guidedPictures(build.pictures, build.look);
  const guidedCanSend = guided.mascotDone && guided.other.length === 0 && !build.working;
  return build.review.state === 'published' ||
    build.review.state === 'returned' && !guidedCanSend ||
    build.review.state === 'making' && !guidedCanSend && !build.working &&
      (picturesOff || !build.pictures.some((picture) => picture.attempts || picture.sha));
}

export function teacherSendCopy(build: Pick<B.TeacherBuild, 'review' | 'pictures'>) {
  const ownMascot = build.pictures.some((picture) => picture.id === 'mascot.idle' && picture.choice === 'own' && picture.sha);
  return {
    action: build.review.state === 'making' ? 'themeDesign.send' : 'lookEditor.sendVersion',
    missing: ownMascot ? 'themeDesign.missingPicturesWithMascot' : 'themeDesign.missingPicturesFromBase',
  } as const;
}

function OwnBuild({ id, onBack, onRedesign, picturesOff, startOpen }: { id: string; onBack: () => void; onRedesign: (() => void) | undefined; picturesOff: boolean; startOpen: boolean }) {
  const { t, locale } = useI18n();
  const qc = useQueryClient();
  const [removeError, setRemoveError] = useState('');
  const [lookPending, setLookPending] = useState(false);
  const [lookOpen, setLookOpen] = useState(false);
  const [sending, setSending] = useState(false);
  // Review can change from another account while this build is still in the teacher's cache.
  const q = useQuery({ queryKey: buildKey(id), queryFn: () => call(B.teacherBuild, { id }), retry: false, staleTime: 0,
    refetchInterval: (query) => query.state.error ? 6000 : query.state.data?.working ? 1800 : false });
  const b = q.data;
  const problem = q.isError ? <Alert>{buildError(t, q.error, true)} <Button onPress={() => void q.refetch()}>{t('themeDesign.tryAgain')}</Button></Alert> : null;
  if (!b) return <div className="cc-stack">{problem ?? <p role="status">{t('common.loading')}</p>}<div><Button onPress={onBack}>{t('common.back')}</Button></div></div>;
  const current = () => qc.getQueryCache().find({ queryKey: buildKey(id), exact: true });
  const before = current();
  const sendCopy = teacherSendCopy(b);
  const refresh = async () => { if (current() === before) await q.refetch(); };
  const update = (next: B.TeacherBuild) => {
    if (current() !== before) return;
    qc.setQueryData<B.TeacherBuild>(buildKey(id), (previous) => previous && previous.version > next.version ? previous : next);
    void qc.invalidateQueries({ queryKey: listKey, exact: true });
  };
  const canSend = b.builtinCopy ? b.review.state !== 'waiting' : separateSendButton(b, picturesOff);
  const manualSend = (pictureDirty = false, pictureBusy = false) => canSend ? <div className="cc-stack">
    {!b.builtinCopy && picturesOff && b.review.state !== 'published' ? <p>{t(sendCopy.missing)}</p> : null}
    <InlineConfirmButton isDisabled={lookPending || sending || q.isError || Boolean(b.working) || pictureDirty || pictureBusy}
      destructive={false} message={t('lookEditor.sendAsk')} confirmLabel={t(sendCopy.action)} cancelLabel={t('common.cancel')}
      onConfirm={async () => {
        if (lookPending || sending || pictureDirty || pictureBusy) return;
        setSending(true);
        setRemoveError('');
        try {
          const result = await call(B.teacherSaveThemeBuild, { id, version: b.version });
          update(result.build);
          if (!result.saved) setRemoveError(t('themeDesign.notSent'));
        } catch (err) { setRemoveError(buildError(t, err, true)); }
        finally { setSending(false); }
      }}>{t(sendCopy.action)}</InlineConfirmButton>
  </div> : null;
  return <div className="cc-card cc-stack">
    <h2 className="cc-h2">{pickText(b.name, locale)}</h2>
    {problem}
    <EditLook role="teacher" kind="build" id={id} startOpen={startOpen}
      art={{ pictures: b.pictures, bandColor: null, builtinCopy: b.builtinCopy }} refreshToken={b.version}
      onSaved={refresh} onPending={setLookPending} onOpen={setLookOpen} readOnlyReason={b.review.state === 'waiting' ? 'waiting' : undefined} />
    <PictureChanges build={b} refresh={refresh} update={update} disabled={q.isError} lookPending={lookPending}
      showEditor={b.review.state !== 'waiting' && b.review.state !== 'published' &&
        Boolean(b.builtinCopy && b.maker || b.working || b.pictures.some((p) => p.attempts || p.state === 'failed' || p.sha))}
      steps={(dirty, busy) => b.builtinCopy ? <div className="cc-stack">
        {b.pictures.every((p) => p.choice === 'base') ? <p>{t('themeCopy.keepsPictures')}</p> : null}
        <p role="status">{t(`themeDesign.state.${b.review.state}`)}</p>
        {b.review.state === 'returned' ? <Alert kind="warning"><p style={{ whiteSpace: 'pre-line', overflowWrap: 'anywhere' }}>{b.review.note}</p></Alert> : null}
        <PictureGallery build={b} />
        {b.working ? <><p role="status">{t('themeDesign.pictureWork')}</p><div>
          <Button isDisabled={busy} onPress={() => void call(B.teacherCancelBuildPictures, { id }).then(update, (err) => setRemoveError(buildError(t, err, true)))}>
            {t('themeDesign.stop')}
          </Button>
        </div></> : null}
        <PictureFailures pictures={b.pictures} teacher copy canEdit={!q.isError && b.review.state !== 'waiting' && b.review.state !== 'published'} />
        {canSend && (dirty || lookPending) ? <p role="status">{t(lookPending ? 'themeDesign.fixLookFirst' : 'themeDesign.saveWordsFirst')}</p> : null}
        {manualSend(dirty, busy)}
      </div> : <PictureSteps teacher canEdit={!q.isError} notePending={dirty} lookPending={lookPending} editorOpen={lookOpen} pictureBusy={busy || sending} data={{ ...b, scheme: b.look.scheme, review: b.review.state, picturesOff }}
      manualSend={manualSend()}
      preview={<>
        {b.review.state === 'returned' ? <Alert kind="warning">
          <p style={{ whiteSpace: 'pre-line', overflowWrap: 'anywhere' }}>{b.review.note}</p>
          <p>{t('themeDesign.canChange')}</p>
        </Alert> : null}
        <PictureGallery build={b} />
      </>}
      pictureUrl={(picture, sha) => pictureUrl(id, picture, sha)}
      stop={async () => update(await call(B.teacherCancelBuildPictures, { id }))}
      queue={async (input) => update(await call(B.teacherMakeBuildPictures, input))}
      save={async (version) => {
        const result = await call(B.teacherSaveThemeBuild, { id, version });
        update(result.build);
        return result.saved;
      }}
      refresh={refresh} />} />
    {b.review.state === 'returned' && onRedesign ? <div><Button onPress={onRedesign}>{t('themeDesign.tryDifferent')}</Button></div> : null}
    {removeError ? <Alert>{removeError}</Alert> : null}
    <div className="cc-row">
      <Button onPress={onBack}>{t('common.back')}</Button>
      {b.review.state !== 'waiting' && b.review.state !== 'published' ? <InlineConfirmButton
        message={t('themeDesign.removePrompt')} confirmLabel={t('themeDesign.remove')} cancelLabel={t('common.cancel')}
        onConfirm={async () => {
          try {
            await call(B.teacherDeleteThemeBuild, { id });
            qc.removeQueries({ queryKey: buildKey(id), exact: true });
            void qc.invalidateQueries({ queryKey: listKey, exact: true });
            onBack();
          } catch (err) { setRemoveError(buildError(t, err, true)); }
        }}>{t('themeDesign.remove')}</InlineConfirmButton> : null}
    </div>
  </div>;
}

export default function TeacherThemes({ search }: { search: Readonly<Record<string, string | undefined>> }) {
  const { t, locale } = useI18n();
  const navigate = useNavigate();
  const qc = useQueryClient();
  const availability = useDesignAvailability('teacher');
  const allowed = Boolean(availability.data && availability.data.reason !== 'teacherPicturesOff');
  const list = useQuery({ queryKey: listKey, queryFn: () => call(B.teacherBuilds, {}), retry: false, staleTime: 0,
    refetchInterval: (q) => q.state.error || q.state.data?.builds.some((b) => b.working) ? 6000 : false });
  const page = (next: { build?: string; design?: string; look?: string } = {}) => navigate({ to: '/teacher/$page', params: { page: 'themes' }, search: next });
  return <main className="cc-page cc-stack">
    <h1 className="cc-h1">{t('themeDesign.title')}</h1>
    {!search.build && !search.design && availability.data?.reason === 'teacherPicturesOff' ? <p>{t('themeDesign.closed.teacherPicturesOff')}</p> : null}
    {search.build && !search.design ? <OwnBuild key={search.build} id={search.build} startOpen={search.look === '1'}
      picturesOff={list.data?.picturesAllowed === false} onBack={() => void page()} onRedesign={allowed ? () => void page({ build: search.build, design: 'different' }) : undefined} />
      : search.design && availability.isPending ? <p role="status">{t('common.loading')}</p>
      : search.design && availability.isError ? <Alert>{buildError(t, availability.error, true)} <Button onPress={() => void availability.refetch()}>{t('themeDesign.tryAgain')}</Button></Alert>
      : search.design && !allowed ? <p>{t('themeDesign.closed.teacherPicturesOff')}</p>
      : search.design ? <div className="cc-card cc-stack"><DesignPanel role="teacher" redesignOf={search.design === 'different' ? search.build : undefined}
        onCancel={() => page()} onOpenBuild={(build) => page({ build })}
        onStarted={(build) => {
          qc.setQueryData(buildKey(build.id), build);
          void qc.invalidateQueries({ queryKey: listKey, exact: true });
          page({ build: build.id });
        }} /></div>
      : <>
        <section className="cc-card cc-stack" aria-labelledby="teacher-builtin-themes">
          <h2 className="cc-h2" id="teacher-builtin-themes">{t('themeCopy.heading')}</h2>
          <ul className="cc-theme-catalogue">
            {THEME_KEYS.map((theme) => <li key={theme} className="cc-stack">
              <ThemePreview theme={theme} compact />
              <CopyThemeButton role="teacher" theme={theme} name={t(themeLabelKey(theme))} onOpen={(id) => {
                void qc.invalidateQueries({ queryKey: listKey, exact: true });
                return page({ build: id, look: '1' });
              }} />
            </li>)}
          </ul>
        </section>
        {allowed && (availability.data?.open || availability.data?.latestId) ? <div><Button variant="primary" onPress={() => page({ design: '1' })}>{t('themeDesign.start')}</Button></div>
          : allowed ? <p role="status">{t(`themeDesign.closed.${availability.data?.reason ?? 'chatNotReady'}`)}</p> : null}
        <p>{t('themeDesign.retention')}</p>
        {list.isError ? <Alert>{buildError(t, list.error, true)} <Button onPress={() => void list.refetch()}>{t('themeDesign.tryAgain')}</Button></Alert> : null}
        {list.isPending ? <p role="status">{t('common.loading')}</p> : list.data?.builds.length ? <ul className="cc-stack">
          {list.data.builds.map((build) => <li key={build.id} className="cc-card cc-stack">
            <strong>{pickText(build.name, locale)}</strong>
            <span>{t(build.readyToSend ? 'themeDesign.readyToSend' : `themeDesign.state.${build.review.state}`)}</span>
            <div><Button onPress={() => page({ build: build.id })}>{t('themes.build.open', { name: pickText(build.name, locale) })}</Button></div>
          </li>)}
        </ul> : list.isSuccess ? <p>{t('themeDesign.empty')}</p> : null}
      </>}
  </main>;
}
