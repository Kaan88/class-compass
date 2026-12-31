import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useNavigate } from '@tanstack/react-router';
import { useRef, useState } from 'react';
import * as B from '../../../shared/contracts/themeBuilds.ts';
import { pickText } from '../../../shared/i18n/index.ts';
import { call, urlFor } from '../../lib/api.ts';
import { errorText } from '../../lib/errors.ts';
import { useI18n } from '../../lib/i18n.tsx';
import { Button } from '../../ui/Button.tsx';
import { Alert } from '../../ui/Feedback.tsx';
import { InlineConfirmButton } from '../../ui/InlineConfirm.tsx';
import { Select, TextArea } from '../../ui/Fields.tsx';
import { DesignPanel, useDesignAvailability } from './DesignPanel.tsx';
import { LookPreview } from './LookPreview.tsx';
import { PictureAllowance, pictureLabel } from './ThemeStages.tsx';
import { PictureSteps } from './PictureSteps.tsx';

const listKey = ['sensitive', 'teacher-theme-builds'] as const;
const buildKey = (id: string) => [...listKey, id];

const pictureUrl = (id: string, picture: string, sha: string) => urlFor(B.teacherBuildPicture, { id, picture, sha });

function PictureGallery({ build }: { build: B.TeacherBuild }) {
  const { t } = useI18n();
  const [open, setOpen] = useState(false);
  const pictures = build.pictures.filter(({ sha, choice }) => sha && choice !== 'none');
  if (!pictures.length) return null;
  return <details className="cc-disclosure" onToggle={(event) => setOpen(event.currentTarget.open)}>
    <summary>{t('themeDesign.finishedPictures')}</summary>
    {open ? <ul style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 9rem), 1fr))', gap: '0.75rem' }}>
      {pictures.map(({ id, sha }) => <li key={id}><figure style={{ margin: 0 }}>
        <img src={pictureUrl(build.id, id, sha!)} alt="" loading="lazy" style={{ width: '100%', height: '8rem', objectFit: 'contain' }} />
        <figcaption>{pictureLabel(t, id)}</figcaption>
      </figure></li>)}
    </ul> : null}
  </details>;
}

export function PictureChanges({ build, refresh, update, setNotePending, disabled }: {
  build: B.TeacherBuild; refresh: () => Promise<unknown>; update: (next: B.TeacherBuild) => void;
  setNotePending: (pending: boolean) => void; disabled: boolean;
}) {
  const { t } = useI18n();
  const [picture, setPicture] = useState('mascot.idle');
  const [edit, setEdit] = useState<{ note: string; was: string } | null>(null);
  const [message, setMessage] = useState('');
  const [busy, setBusy] = useState(false);
  const locked = useRef(false);
  const payment = useRef<{ key: string; opId: string } | null>(null);
  const saved = build.pictures.find((p) => p.id === picture);
  const note = edit?.note ?? saved?.note ?? '';
  const dirty = Boolean(edit && note.trim() !== edit.was);
  const unavailable = disabled || busy || Boolean(build.working);
  const change = async (action: 'note' | 'none' | 'own' | 'pay') => {
    if (locked.current || unavailable) return;
    locked.current = true;
    setBusy(true);
    setNotePending(true);
    setMessage('');
    let keepPending = dirty;
    try {
      let current = build;
      const choice = action === 'none' || action === 'own' ? action : undefined;
      if (choice || dirty) {
        current = await call(B.teacherUpdateBuildPicture, { id: build.id, picture,
          ...(dirty ? { note: note.trim(), was: edit?.was } : {}), ...(choice ? { choice } : {}) });
        update(current);
        setEdit(null);
        keepPending = false;
      }
      if (action === 'pay') {
        if (!current.maker || current.maker !== build.maker || B.picturesAvailable(current.left) < 1) {
          setMessage(t('themeDesign.blocked.pictures'));
          return;
        }
        const key = JSON.stringify([picture, current.version, current.maker]);
        const opId = payment.current?.key === key ? payment.current.opId : crypto.randomUUID();
        payment.current = { key, opId };
        update(await call(B.teacherMakeBuildPictures, { id: current.id, version: current.version, maker: current.maker, pictures: [picture], opId }));
      } else setMessage(t('common.saved'));
    } catch (err) { setMessage(errorText(t, err)); }
    finally {
      try { await refresh(); } finally { locked.current = false; setBusy(false); setNotePending(keepPending); }
    }
  };
  return <details className="cc-disclosure">
    <summary>{t('themeDesign.editPictures')}</summary>
    <div className="cc-stack">
      <Select label={t('themeDesign.editPictures')} value={picture}
        items={B.paidThemePictures(build.look).map((id) => ({ id, label: pictureLabel(t, id) }))}
        onChange={(id) => { if (!locked.current) { setPicture(id); setEdit(null); setNotePending(false); setMessage(''); } }} />
      <TextArea label={t('themeDesign.pictureNote')} value={note} isReadOnly={unavailable} onChange={(value) => {
        const was = edit?.was ?? saved?.note ?? '';
        setEdit({ note: value, was });
        setNotePending(value.trim() !== was);
      }} maxLength={B.BUILD_TEXT_LIMITS.note} rows={2} />
      <div className="cc-row">
        <Button isDisabled={unavailable || !dirty} onPress={() => void change('note')}>{t('common.save')}</Button>
        <Button isDisabled={unavailable} onPress={() => void change('none')}>{t('themeDesign.noPicture')}</Button>
        <Button isDisabled={unavailable || !saved?.sha} onPress={() => void change('own')}>{t('themeDesign.keepPicture')}</Button>
      </div>
      <PictureAllowance left={build.left} />
      <div><Button isDisabled={unavailable || !build.maker || B.picturesAvailable(build.left) < 1}
        onPress={() => void change('pay')}>{t('themeDesign.retryOne')}</Button></div>
      {message ? <p role="status">{message}</p> : null}
    </div>
  </details>;
}

function OwnBuild({ id, onBack, onRedesign }: { id: string; onBack: () => void; onRedesign: () => void }) {
  const { t, locale } = useI18n();
  const qc = useQueryClient();
  const [removeError, setRemoveError] = useState('');
  const [notePending, setNotePending] = useState(false);
  // Review can change from another account while this build is still in the teacher's cache.
  const q = useQuery({ queryKey: buildKey(id), queryFn: () => call(B.teacherBuild, { id }), retry: false, staleTime: 0,
    refetchInterval: (query) => query.state.error ? 6000 : query.state.data?.working ? 1800 : false });
  const b = q.data;
  const problem = q.isError ? <Alert>{errorText(t, q.error)} <Button onPress={() => void q.refetch()}>{t('themeDesign.tryAgain')}</Button></Alert> : null;
  if (!b) return <div className="cc-stack">{problem ?? <p role="status">{t('common.loading')}</p>}<div><Button onPress={onBack}>{t('common.back')}</Button></div></div>;
  const current = () => qc.getQueryCache().find({ queryKey: buildKey(id), exact: true });
  const before = current();
  const refresh = async () => { if (current() === before) await q.refetch(); };
  const update = (next: B.TeacherBuild) => {
    if (current() !== before) return;
    qc.setQueryData<B.TeacherBuild>(buildKey(id), (previous) => previous && previous.version > next.version ? previous : next);
    void qc.invalidateQueries({ queryKey: listKey, exact: true });
  };
  return <div className="cc-card cc-stack">
    <h2 className="cc-h2">{pickText(b.name, locale)}</h2>
    {problem}
    <PictureSteps teacher canEdit={!q.isError} notePending={notePending} data={{ ...b, scheme: b.look.scheme, review: b.review.state }}
      preview={<>
        {b.review.state === 'returned' ? <Alert kind="warning">
          <p style={{ whiteSpace: 'pre-line', overflowWrap: 'anywhere' }}>{b.review.note}</p>
          <p>{t('themeDesign.canChange')}</p>
        </Alert> : null}
        {b.review.state !== 'making' ? <LookPreview look={b.look} hasPictures /> : null}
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
      refresh={refresh} />
    {b.review.state !== 'waiting' && b.review.state !== 'published' && (b.working || b.pictures.some((p) => p.attempts || p.state === 'failed' || p.sha)) ?
      <PictureChanges build={b} refresh={refresh} update={update} setNotePending={setNotePending} disabled={q.isError} /> : null}
    {b.review.state === 'returned' ? <div><Button onPress={onRedesign}>{t('themeDesign.tryDifferent')}</Button></div> : null}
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
          } catch (err) { setRemoveError(errorText(t, err)); }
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
  const list = useQuery({ queryKey: listKey, enabled: allowed, queryFn: () => call(B.teacherBuilds, {}), retry: false, staleTime: 0,
    refetchInterval: (q) => q.state.error ? 6000 : false });
  const page = (next: { build?: string; design?: string } = {}) => void navigate({ to: '/teacher/$page', params: { page: 'themes' }, search: next });
  return <main className="cc-page cc-stack">
    <h1 className="cc-h1">{t('themeDesign.title')}</h1>
    {availability.isPending ? <p role="status">{t('common.loading')}</p>
      : availability.isError && !availability.data ? <Alert>{errorText(t, availability.error)} <Button onPress={() => void availability.refetch()}>{t('themeDesign.tryAgain')}</Button></Alert>
      : !allowed ? <p role="status">{t('themeDesign.closed.teacherPicturesOff')}</p>
      : search.design ? <div className="cc-card cc-stack"><DesignPanel role="teacher" redesignOf={search.design === 'different' ? search.build : undefined}
        onCancel={() => page()} onOpenBuild={(build) => page({ build })}
        onStarted={(build) => {
          qc.setQueryData(buildKey(build.id), build);
          void qc.invalidateQueries({ queryKey: listKey, exact: true });
          page({ build: build.id });
        }} /></div>
      : search.build ? <OwnBuild key={search.build} id={search.build} onBack={() => page()} onRedesign={() => page({ build: search.build, design: 'different' })} />
      : <>
        {availability.data?.open || availability.data?.latestId ? <div><Button variant="primary" onPress={() => page({ design: '1' })}>{t('themeDesign.start')}</Button></div>
          : <p role="status">{t(`themeDesign.closed.${availability.data?.reason ?? 'chatNotReady'}`)}</p>}
        {list.isError ? <Alert>{errorText(t, list.error)} <Button onPress={() => void list.refetch()}>{t('themeDesign.tryAgain')}</Button></Alert> : null}
        {list.isPending ? <p role="status">{t('common.loading')}</p> : list.data?.builds.length ? <ul className="cc-stack">
          {list.data.builds.map((build) => <li key={build.id} className="cc-card cc-stack">
            <strong>{pickText(build.name, locale)}</strong>
            <span>{t(`themeDesign.state.${build.review.state}`)}</span>
            <div><Button onPress={() => page({ build: build.id })}>{t('themes.build.open', { name: pickText(build.name, locale) })}</Button></div>
          </li>)}
        </ul> : list.isSuccess ? <p>{t('themeDesign.empty')}</p> : null}
      </>}
  </main>;
}
