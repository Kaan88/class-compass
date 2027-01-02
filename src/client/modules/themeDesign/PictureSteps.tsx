import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import type { z } from 'zod';
import * as B from '../../../shared/contracts/themeBuilds.ts';
import { isPictureSlot, SLOTS } from '../../../shared/themePackage/slots.ts';
import { readLookTab, writeLookTab } from '../../lib/lookTab.ts';
import { buildError } from './buildError.ts';
import { useI18n } from '../../lib/i18n.tsx';
import { Button } from '../../ui/Button.tsx';
import { Alert } from '../../ui/Feedback.tsx';
import { PictureAllowance, PictureBlock, pictureLabel, ThemeMascot, ThemeStepHeading } from './ThemeStages.tsx';

type Picture = Pick<B.BuildPicture, 'id' | 'sha' | 'choice' | 'baseChosen' | 'state' | 'attempts' | 'failure' | 'repeatedRefusal' | 'withAnchor'> & Partial<Pick<B.BuildPicture, 'prompt'>>;
export type PictureStepsData = {
  id: string; version: number; maker: string | null; left: B.BuildPicturesLeft; ready: number; total: number; working: number;
  pictures: Picture[]; scheme: 'light' | 'dark';
  review: B.TeacherBuild['review']['state'];
  lookNeedsSave?: boolean;
  picturesOff?: boolean;
};

const IDLE = 'mascot.idle';
function failureMessage(picture: Picture, teacher: boolean) {
  const { id, failure } = picture;
  if (!failure || failure === 'uncertain') return null;
  if (teacher) return `themeDesign.failure.${failure}` as const;
  if (failure === 'unusable' && isPictureSlot(id) && SLOTS[id].kind !== 'cutout') return 'themes.build.failure.unusableFull';
  return `themes.build.failure.${failure}` as const;
}
export function PictureFailures({ pictures, teacher, canEdit, copy = false }: { pictures: Picture[]; teacher: boolean; canEdit: boolean; copy?: boolean }) {
  const { t } = useI18n();
  const failures = pictures.filter((p) => p.state === 'failed' && !B.pictureSettled(p));
  const uncertain = failures.filter((p) => p.failure === 'uncertain').map((p) => pictureLabel(t, p.id));
  return <>
    {failures.length ? <ul aria-live={copy ? 'polite' : undefined}>{failures.map((p) => {
      const failure = failureMessage(p, teacher);
      const words = B.pictureTakesExtraWords(p.id);
      const advice = copy ? words ? 'themeCopy.repeatedRefusal' : 'themeCopy.repeatedTextureRefusal'
        : teacher ? words ? 'themeDesign.repeatedRefusal' : 'themeDesign.repeatedTextureRefusal'
          : words ? 'themes.build.repeatedRefusal' : 'themes.build.repeatedTextureRefusal';
      return <li key={p.id}>
        <strong>{pictureLabel(t, p.id)}</strong>{failure ? `: ${t(failure)}` : null}
        {p.repeatedRefusal && canEdit ? <p>{t(advice)}{!teacher ? <> {t('themeDesign.adminRefusalChoices')}</> : null}</p> : null}
      </li>;
    })}</ul> : null}
    {uncertain.length ? <p role="status">{t('assistantChat.flow.uncertain', { pictures: uncertain.join(', ') })}</p> : null}
  </>;
}

export function PictureSteps({ data, teacher = false, pictureUrl, queue, save, refresh, stop, preview, manualSend, canEdit = true, notePending = false, lookPending = false, editorOpen = false, pictureBusy = false }: {
  data: PictureStepsData; teacher?: boolean; canEdit?: boolean;
  pictureUrl: (picture: string, sha: string) => string;
  queue: (input: z.infer<typeof B.makeBuildPictures.input>) => Promise<unknown>;
  save: (version: number) => Promise<boolean>;
  refresh: () => Promise<unknown>;
  stop?: () => Promise<unknown>;
  preview?: ReactNode;
  manualSend?: ReactNode;
  notePending?: boolean;
  lookPending?: boolean;
  editorOpen?: boolean;
  pictureBusy?: boolean;
}) {
  const { t } = useI18n();
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const locked = useRef(false);
  const saved = useRef<number | null>(null);
  const payment = useRef<{ quote: string; opId: string } | null>(null);
  const handler = useRef({ save, refresh });
  useEffect(() => { handler.current = { save, refresh }; }, [save, refresh]);
  const mascot = data.pictures.find((p) => p.id === IDLE);
  const { mascotDone, other, confirmed } = B.guidedPictures(data.pictures, data);
  const review = data.review;
  const holdKey = `manual.${teacher ? 'teacher' : 'admin'}.${data.id}`;
  const [tabHold, setManual] = useState(() => readLookTab(holdKey) === '1');
  const manual = tabHold || data.lookNeedsSave || data.picturesOff;
  const picturesStarted = data.working > 0 || data.pictures.some((picture) => picture.attempts > 0 || picture.sha);
  useLayoutEffect(() => {
    if ((editorOpen || lookPending) && picturesStarted && review === 'making' && !tabHold) {
      writeLookTab(holdKey, '1');
      setManual(true);
    }
  }, [editorOpen, lookPending, picturesStarted, review, holdKey, tabHold]);
  const completed = mascotDone && other.length === 0 && !data.working;
  const notSaved = t(teacher ? 'themeDesign.notSent' : 'assistantChat.flow.notSaved');
  const afterPictures = t(teacher ? 'themeDesign.teacherAutoSend' : 'themeDesign.adminAutoSave');
  const manualNote = t(data.lookNeedsSave ? 'themeDesign.manualAfterChange' : 'themeDesign.manualAfterLook');
  const progressNote = data.lookNeedsSave || tabHold || editorOpen ? manualNote : data.picturesOff ? null : afterPictures;
  const autoSave = canEdit && !manual && !editorOpen && !lookPending && !notePending && !pictureBusy && !busy && review === 'making' && completed && confirmed ? data.version : null;

  useEffect(() => {
    if (autoSave === null || saved.current !== null || locked.current) return;
    saved.current = autoSave;
    locked.current = true;
    setBusy(true);
    void handler.current.save(autoSave).then((ok) => {
      if (!ok) setError(notSaved);
    }, (err) => setError(buildError(t, err, teacher))).finally(async () => {
      try { await handler.current.refresh(); } finally { locked.current = false; setBusy(false); }
    });
  }, [autoSave, notSaved, t, teacher]);

  const perform = async (task: () => Promise<unknown>) => {
    if (locked.current || pictureBusy) return;
    locked.current = true;
    setBusy(true);
    setError('');
    try { await task(); } catch (err) { setError(buildError(t, err, teacher)); }
    finally {
      try { await refresh(); } finally { locked.current = false; setBusy(false); }
    }
  };
  const buy = (pictures: string[]) => {
    if (!canEdit || notePending || lookPending || pictureBusy || !data.maker || !pictures.length || pictures.length > B.picturesAvailable(data.left)) return;
    const maker = data.maker;
    const quote = JSON.stringify([data.version, maker, pictures]);
    const opId = payment.current?.quote === quote ? payment.current.opId : crypto.randomUUID();
    payment.current = { quote, opId };
    void perform(() => queue({ id: data.id, version: data.version, maker, pictures, opId }));
  };
  const action = completed ? [] : mascotDone ? other.map((p) => p.id) : [IDLE];
  const quotes = B.quoteBuildPictures(action.flatMap((id) => {
    const picture = data.pictures.find((p) => p.id === id);
    return picture ? [picture] : [];
  }));
  const retry = mascotDone ? other.some((p) => p.attempts > 0 || p.state === 'failed') : Boolean(mascot?.attempts || mascot?.state === 'failed');
  const settled = review === 'waiting' || review === 'published';
  const canSendWithoutPictures = Boolean(data.picturesOff && manualSend && !data.working);
  const step = settled || completed || canSendWithoutPictures ? 'stepSave' : mascotDone ? 'stepOther' : 'stepMascot';
  const mascotState = mascot?.state === 'making' || mascot?.state === 'queued' ? 'working' : mascot?.choice === 'none' ? 'none'
    : B.pictureSettled(mascot) || data.picturesOff && !mascot?.sha && !data.working ? 'base'
      : mascot?.sha ? 'ready' : mascot?.state ?? 'empty';
  const showAction = !data.picturesOff && !data.working && !settled && action.length > 0;
  const block = B.pictureLimitBlock(data.left, action.length);
  const retryBlock = B.pictureLimitBlock(data.left, other.length + 1);
  const canBuy = canEdit && !notePending && !lookPending && !pictureBusy && Boolean(data.maker) && !block;
  return <section className="cc-stack" data-testid="theme-picture-steps">
    <ThemeStepHeading step={step} focus={!editorOpen} teacher={teacher} level={teacher ? 3 : 2} />
    {review !== 'making' ? <p role="status">{t(`themeDesign.state.${review}`)}</p> : null}
    {preview}
    {!settled ? <>
      <ThemeMascot image={mascot?.choice !== 'none' && mascotState !== 'base' && mascot?.sha ? pictureUrl(IDLE, mascot.sha) : null}
        state={mascotState}
        ready={data.ready} total={data.total} />
      {data.working ? <><p role="status">{t('themeDesign.pictureWork')}</p>
        {mascotDone && review === 'making' && progressNote ? <p>{progressNote}</p> : null}
      </> : null}
      <PictureFailures pictures={data.pictures} teacher={teacher} canEdit={canEdit} />
    </> : null}
    {(notePending || lookPending) && !settled && (showAction || completed) ? <p role="status">
      {t(lookPending ? 'themeDesign.fixLookFirst' : 'themeDesign.saveWordsFirst')}
    </p> : null}
    {completed && !settled && (tabHold || data.lookNeedsSave) ? <p>{manualNote}</p> : null}
    {showAction ? <>
      <PictureAllowance left={data.left} />
      {!data.maker || block ? <p role="status"><PictureBlock reason={!data.maker ? 'pictures' : block!} teacher={teacher} /></p> : null}
      {mascotDone && review === 'making' && progressNote ? <p>{progressNote}</p> : null}
      {quotes.some((p) => p.prompt) ? <details className="cc-theme-build-prompt">
        <summary>{t('themes.build.prompt')}</summary>
        <ul className="cc-stack">{quotes.map((p) => <li key={p.id}>
          <strong>{pictureLabel(t, p.id)}</strong><pre>{p.prompt ?? t('themes.build.promptMissing')}</pre>
        </li>)}</ul>
      </details> : null}
      <div className="cc-row"><Button variant="primary" isPending={busy} isDisabled={!canBuy} onPress={() => buy(action)}>
        {t(retry ? action.length === 1 ? 'themeDesign.retryOne' : 'themeDesign.retryPictures' :
          mascotDone ? action.length === 1 ? 'themeDesign.buyOtherOne' : 'themeDesign.buyOther' : 'themeDesign.buyMascot', { count: action.length })}
      </Button>
      {mascot?.sha && mascot.choice === 'own' ? <div className="cc-stack">
        {mascot.prompt ? <details className="cc-theme-build-prompt">
          <summary>{t('themes.build.pictureAction', { action: t('themes.build.prompt'), picture: pictureLabel(t, IDLE) })}</summary>
          <pre>{mascot.prompt}</pre>
        </details> : null}
        <div><Button size="small" isDisabled={!canEdit || notePending || lookPending || pictureBusy || busy || !data.maker || Boolean(retryBlock)}
          onPress={() => buy([IDLE])}>{t('themeDesign.retryMascot')}</Button></div>
        {data.maker && retryBlock && !block ? <p>{t('themeDesign.remakeNeedsRoom')} <PictureBlock reason={retryBlock} teacher={teacher} /></p> : null}
      </div> : null}</div>
    </> : null}
    {data.pictures.some((p) => p.state === 'queued') && !settled && stop ? <div><Button isPending={busy} isDisabled={!canEdit}
      onPress={() => void perform(stop)}>{t('themeDesign.stop')}</Button></div> : null}
    {completed && !settled && (review !== 'making' || manual || editorOpen || !confirmed || error || saved.current !== null && !busy) ? <div>
      <Button variant="primary" isPending={busy} isDisabled={!canEdit || notePending || lookPending || pictureBusy} onPress={() => void perform(async () => {
        if (!await save(data.version)) setError(notSaved);
      })}>{t(teacher ? 'themeDesign.send' : 'themes.import.saveDraft')}</Button>
    </div> : null}
    {manualSend}
    {error && !settled ? <Alert>{error}</Alert> : null}
  </section>;
}
