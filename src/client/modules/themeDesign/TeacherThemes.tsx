import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useNavigate } from '@tanstack/react-router';
import { useState } from 'react';
import * as B from '../../../shared/contracts/themeBuilds.ts';
import { pickText, type MessageKey } from '../../../shared/i18n/index.ts';
import { call, urlFor } from '../../lib/api.ts';
import { errorText } from '../../lib/errors.ts';
import { useI18n } from '../../lib/i18n.tsx';
import { Button } from '../../ui/Button.tsx';
import { Alert } from '../../ui/Feedback.tsx';
import { InlineConfirmButton } from '../../ui/InlineConfirm.tsx';
import { Select, TextArea } from '../../ui/Fields.tsx';
import { DesignPanel, LookPreview, useDesignAvailability } from './DesignPanel.tsx';
import { PictureAllowance } from './ThemeStages.tsx';
import { PictureSteps } from './PictureSteps.tsx';

const listKey = ['sensitive', 'teacher-theme-builds'] as const;
const buildKey = (id: string) => [...listKey, id];

function pictureLabel(t: ReturnType<typeof useI18n>['t'], id: string) {
  return t(`themes.build.picture.${id.replace(/\.\d+$/u, '')}` as MessageKey, { number: Number(/\d+$/u.exec(id)?.[0] ?? 0) + 1 });
}

function PictureChanges({ build, refresh }: { build: B.TeacherBuild; refresh: () => Promise<unknown> }) {
  const { t } = useI18n();
  const [picture, setPicture] = useState('mascot.idle');
  const [note, setNote] = useState('');
  const [message, setMessage] = useState('');
  const [busy, setBusy] = useState(false);
  const change = async (choice?: 'none' | 'own') => {
    if (busy || build.working) return;
    setBusy(true);
    setMessage('');
    try {
      await call(B.teacherUpdateBuildPicture, { id: build.id, picture, ...(choice ? { choice } : { note }) });
      await refresh();
      setMessage(t('common.saved'));
    } catch (err) { setMessage(errorText(t, err)); }
    finally { setBusy(false); }
  };
  return <details className="cc-disclosure">
    <summary>{t('themeDesign.editPictures')}</summary>
    <div className="cc-stack">
      <Select label={t('themeDesign.editPictures')} value={picture}
        items={build.pictures.filter(({ id }) => B.pictureOffered(id, build.look) && !B.DERIVED_PICTURES.includes(id))
          .map(({ id }) => ({ id, label: pictureLabel(t, id) }))}
        onChange={(id) => { setPicture(id); setNote(''); setMessage(''); }} />
      <TextArea label={t('themeDesign.pictureNote')} value={note} onChange={setNote} maxLength={B.BUILD_TEXT_LIMITS.note} rows={2} />
      <div className="cc-row">
        <Button isDisabled={busy || Boolean(build.working) || !note.trim()} onPress={() => void change()}>{t('common.save')}</Button>
        <Button isDisabled={busy || Boolean(build.working)} onPress={() => void change('none')}>{t('themeDesign.noPicture')}</Button>
        <Button isDisabled={busy || Boolean(build.working) || !build.pictures.find((p) => p.id === picture)?.sha}
          onPress={() => void change('own')}>{t('themeDesign.keepPicture')}</Button>
      </div>
      <PictureAllowance left={build.left} />
      <div><Button isDisabled={busy || Boolean(build.working) || !build.maker || B.picturesAvailable(build.left) < 1}
        onPress={() => void (async () => {
          if (!build.maker || busy) return;
          setBusy(true);
          setMessage('');
          try { await call(B.teacherMakeBuildPictures, { id: build.id, version: build.version, maker: build.maker,
            pictures: [picture], opId: crypto.randomUUID() }); }
          catch (err) { setMessage(errorText(t, err)); }
          finally { await refresh(); setBusy(false); }
        })()}>{t('themeDesign.retryPictures', { count: 1 })}</Button></div>
      {message ? <p role="status">{message}</p> : null}
    </div>
  </details>;
}

function OwnBuild({ id, onBack, onRedesign }: { id: string; onBack: () => void; onRedesign: () => void }) {
  const { t, locale } = useI18n();
  const qc = useQueryClient();
  const [removeError, setRemoveError] = useState('');
  // Review can change from another account while this build is still in the teacher's cache.
  const q = useQuery({ queryKey: buildKey(id), queryFn: () => call(B.teacherBuild, { id }), retry: false, staleTime: 0,
    refetchInterval: (query) => !query.state.error && query.state.data?.working ? 1800 : false });
  const b = q.data;
  if (q.isError) return <Alert>{errorText(t, q.error)}</Alert>;
  if (!b) return <p role="status">{t('common.loading')}</p>;
  const refresh = () => q.refetch();
  const update = (next: B.TeacherBuild) => {
    qc.setQueryData(buildKey(id), next);
    void qc.invalidateQueries({ queryKey: listKey, exact: true });
  };
  return <div className="cc-card cc-stack">
    <h2 className="cc-h2">{pickText(b.name, locale)}</h2>
    {b.review.state === 'returned' ? <Alert kind="warning">
      <h3 className="cc-h3">{t('themeDesign.state.returned')}</h3>
      <p>{b.review.note}</p><p>{t('themeDesign.canChange')}</p>
      <div><Button onPress={onRedesign}>{t('themeDesign.tryDifferent')}</Button></div>
    </Alert> : null}
    <LookPreview look={b.look} />
    {b.review.state === 'returned' ? <PictureChanges build={b} refresh={refresh} /> : null}
    <PictureSteps teacher data={{ ...b, scheme: b.look.scheme, review: b.review.state }}
      pictureUrl={(picture, sha) => urlFor(B.teacherBuildPicture, { id, picture, sha })}
      queue={async (input) => update(await call(B.teacherMakeBuildPictures, input))}
      save={async (version) => {
        const result = await call(B.teacherSaveThemeBuild, { id, version });
        update(result.build);
        return result.saved;
      }}
      refresh={refresh} />
    {removeError ? <Alert>{removeError}</Alert> : null}
    <div className="cc-row">
      <Button onPress={onBack}>{t('common.back')}</Button>
      {b.review.state === 'making' || b.review.state === 'returned' ? <InlineConfirmButton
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
  const list = useQuery({ queryKey: listKey, enabled: allowed, queryFn: () => call(B.teacherBuilds, {}), retry: false, staleTime: 0 });
  const page = (next: { build?: string; design?: string } = {}) => void navigate({ to: '/teacher/$page', params: { page: 'themes' }, search: next });
  return <main className="cc-page cc-stack">
    <h1 className="cc-h1">{t('themeDesign.title')}</h1>
    {availability.isPending ? <p role="status">{t('common.loading')}</p>
      : availability.isError ? <Alert>{errorText(t, availability.error)}</Alert>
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
        {availability.data?.open ? <div><Button variant="primary" onPress={() => page({ design: '1' })}>{t('themeDesign.start')}</Button></div>
          : <p role="status">{t(`themeDesign.closed.${availability.data?.reason ?? 'chatNotReady'}`)}</p>}
        {list.isError ? <Alert>{errorText(t, list.error)}</Alert> : null}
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
