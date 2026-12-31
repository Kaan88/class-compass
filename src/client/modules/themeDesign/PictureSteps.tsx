import { useEffect, useRef, useState } from 'react';
import type { z } from 'zod';
import * as B from '../../../shared/contracts/themeBuilds.ts';
import { errorText } from '../../lib/errors.ts';
import { useI18n } from '../../lib/i18n.tsx';
import { Button } from '../../ui/Button.tsx';
import { Alert } from '../../ui/Feedback.tsx';
import { PictureAllowance, ThemeMascot, ThemeStepHeading } from './ThemeStages.tsx';

type Picture = Pick<B.BuildPicture, 'id' | 'sha' | 'choice' | 'state' | 'attempts' | 'failure'>;
export type PictureStepsData = {
  id: string; version: number; maker: string | null; left: B.BuildPicturesLeft; ready: number; total: number; working: number;
  pictures: Picture[]; scheme: 'light' | 'dark';
  review: 'making' | 'waiting' | 'returned' | 'published';
};

const IDLE = 'mascot.idle';
export function PictureSteps({ data, teacher = false, pictureUrl, queue, save, refresh, canEdit = true }: {
  data: PictureStepsData; teacher?: boolean; canEdit?: boolean;
  pictureUrl: (picture: string, sha: string) => string;
  queue: (input: z.infer<typeof B.makeBuildPictures.input>) => Promise<unknown>;
  save: (version: number) => Promise<boolean>;
  refresh: () => Promise<unknown>;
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
  const other = data.pictures.filter((p) => p.id !== IDLE && !B.DERIVED_PICTURES.includes(p.id) &&
    B.pictureOffered(p.id, data) && p.choice !== 'none' && !p.sha);
  const review = data.review;
  const completed = Boolean(mascot?.sha) && other.length === 0 && !data.working;
  const confirmed = data.pictures.some((p) => p.id !== IDLE && (p.attempts > 0 || p.sha));
  const autoSave = canEdit && !busy && review === 'making' && completed && confirmed ? data.version : null;

  useEffect(() => {
    if (autoSave === null || saved.current === autoSave || locked.current) return;
    saved.current = autoSave;
    locked.current = true;
    void handler.current.save(autoSave).then((ok) => {
      if (!ok) setError(t('assistantChat.flow.notSaved'));
    }, (err) => setError(errorText(t, err))).finally(() => {
      locked.current = false;
      void handler.current.refresh();
    });
  }, [autoSave, t]);

  const perform = async (task: () => Promise<unknown>) => {
    if (locked.current) return;
    locked.current = true;
    setBusy(true);
    setError('');
    try { await task(); } catch (err) { setError(errorText(t, err)); }
    finally {
      try { await refresh(); } finally { locked.current = false; setBusy(false); }
    }
  };
  const buy = (pictures: string[]) => {
    if (!data.maker || !pictures.length || pictures.length > B.picturesAvailable(data.left)) return;
    const maker = data.maker;
    const quote = JSON.stringify([data.version, maker, pictures]);
    const opId = payment.current?.quote === quote ? payment.current.opId : crypto.randomUUID();
    payment.current = { quote, opId };
    void perform(() => queue({ id: data.id, version: data.version, maker, pictures, opId }));
  };
  const action = completed ? [] : mascot?.sha ? other.map((p) => p.id) : [IDLE];
  const retry = mascot?.sha ? other.some((p) => p.attempts > 0) : Boolean(mascot?.attempts);
  const step = review === 'waiting' || review === 'published' || completed ? 'stepSave' : mascot?.sha ? 'stepOther' : 'stepMascot';
  const showAction = canEdit && !data.working && review !== 'waiting' && review !== 'published' && action.length > 0;

  return <section className="cc-stack" data-testid="theme-picture-steps">
    <ThemeStepHeading step={step} focus teacher={teacher} level={teacher ? 3 : 2} />
    {review === 'waiting' || review === 'published' ? <p role="status">{t(`themeDesign.state.${review}`)}</p> : <>
      <ThemeMascot image={mascot?.sha ? pictureUrl(IDLE, mascot.sha) : null}
        state={mascot?.sha ? 'ready' : mascot?.state === 'making' || mascot?.state === 'queued' ? 'working' : mascot?.state ?? 'empty'}
        ready={data.ready} total={data.total} />
      {data.working ? <p role="status">{t('themeDesign.pictureWork')}</p> : null}
      {data.pictures.some((p) => p.state === 'failed') ? <p role="status">{t('assistantChat.flow.noAutoRetry')}</p> : null}
    </>}
    {showAction ? <>
      <PictureAllowance left={data.left} />
      {!data.maker || action.length > B.picturesAvailable(data.left) ? <p role="status">
        {t(!data.maker ? 'assistantChat.flow.makerUnavailable' : 'assistantChat.flow.allowanceUnavailable')}
      </p> : null}
      {!retry && mascot?.sha ? <p>{t('assistantChat.flow.autoSave')}</p> : null}
      <div><Button variant="primary" isPending={busy} isDisabled={!data.maker || action.length > B.picturesAvailable(data.left)}
        onPress={() => buy(action)}>
        {t(retry ? 'themeDesign.retryPictures' : mascot?.sha ? 'themeDesign.buyOther' : 'themeDesign.buyMascot', { count: action.length })}
      </Button></div>
    </> : null}
    {canEdit && completed && (review === 'returned' || !confirmed || error) ? <div>
      <Button isPending={busy} onPress={() => void perform(async () => {
        if (!await save(data.version)) setError(t('assistantChat.flow.notSaved'));
      })}>{t(teacher ? 'themeDesign.send' : 'themes.import.saveDraft')}</Button>
    </div> : null}
    {error ? <Alert>{error}</Alert> : null}
  </section>;
}
