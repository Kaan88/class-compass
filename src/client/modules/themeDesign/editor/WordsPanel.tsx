import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useEffect, useRef, useState } from 'react';
import * as D from '../../../../shared/contracts/themeDesigns.ts';
import { useI18n } from '../../../lib/i18n.tsx';
import { call } from '../../../lib/api.ts';
import { Button } from '../../../ui/Button.tsx';
import { Alert } from '../../../ui/Feedback.tsx';
import { InlineConfirmButton } from '../../../ui/InlineConfirm.tsx';
import { TextArea } from '../../../ui/Fields.tsx';
import { lookError, optionName, qualifiedFieldName } from './feedback.tsx';
import { reasonOf } from '../../../lib/errors.ts';
import { readLookTab, writeLookTab } from '../../../lib/lookTab.ts';
import type { SavedLook, Snapshot } from './draft.ts';
import type { Target } from './useLookDraft.ts';

export function WordsPanel({ target, saved, disabled, accept, proposal, onPreview, onName, onLag }: {
  target: Target; saved: SavedLook; disabled: boolean;
  accept: (action: () => Promise<SavedLook>) => void;
  proposal: Snapshot['look'] | null; onPreview: (value: Snapshot['look'] | null) => void;
  onName: () => void; onLag: () => void;
}) {
  const { t } = useI18n();
  const qc = useQueryClient();
  const { role, id, kind } = target;
  const latestKey = ['sensitive', 'look-words', role, kind, id];
  const availability = useQuery({ queryKey: ['sensitive', 'look-words-availability', role], retry: false,
    queryFn: () => call(role === 'teacher' ? D.teacherDesignAvailability : D.adminDesignAvailability, {}) });
  const latest = useQuery({ queryKey: latestKey, retry: false,
    queryFn: () => call(role === 'teacher' ? D.teacherLatestWords : D.adminLatestWords, { kind, id }) });
  const jobId = latest.data?.id;
  const job = useQuery({ queryKey: ['sensitive', 'look-words-result', role, jobId], enabled: Boolean(jobId), retry: false,
    queryFn: () => call(role === 'teacher' ? D.teacherWordsResult : D.adminWordsResult, { id: jobId! }),
    refetchInterval: (q) => q.state.data?.state === 'designing' ? 1800 : false });
  const [description, setDescription] = useState('');
  const [labels, setLabels] = useState(false);
  const [error, setError] = useState<unknown>(null);
  const [starting, setStarting] = useState(false);
  const dismissKey = `words.${role}.${kind}.${id}`;
  const [left, setLeft] = useState(() => readLookTab(dismissKey));
  const disclosure = useRef<HTMLDetailsElement>(null);
  const summary = useRef<HTMLElement>(null);
  const seen = useRef<string | null>(null);
  const locked = useRef(false);
  const result = job.data?.id === left ? undefined : job.data;
  const busy = result?.state === 'designing' || starting;
  const stale = result?.target.version !== saved.version;
  const open = availability.data?.wordsOpen ?? availability.data?.open;
  const reopen = result && !stale && (result.state === 'designing' || result.state === 'ready') ? result.id : null;
  useEffect(() => {
    if (reopen && seen.current !== reopen && disclosure.current) {
      seen.current = reopen;
      disclosure.current.open = true;
    }
  }, [reopen]);
  const ready = result?.state === 'ready' ? result : null;
  const kept = ready?.keptPins ?? (result?.state === 'failed' ? result.blockingPins ?? [] : []);
  const useProposal = () => {
    if (!ready || stale || disabled) return;
    accept(async () => {
      const next = await call(role === 'teacher' ? D.teacherAcceptWords : D.adminAcceptWords, { id: ready.id });
      await job.refetch();
      return next;
    });
    onPreview(null);
    summary.current?.focus();
  };
  const confirmDark = ready?.look.scheme === 'dark' && saved.look.scheme !== 'dark' && saved.darkSwitchCancelsTexture;
  const start = async (allowPinned = false) => {
    if (disabled || !open || busy || !description.trim() || locked.current) return;
    const cacheEntry = qc.getQueryCache().find({ queryKey: latestKey, exact: true });
    locked.current = true;
    setStarting(true);
    setError(null);
    try {
      const input = { target: { kind, id, version: saved.version }, description,
        // Label consent is explicit. Include appearance groups, so a mixed request still works.
        ...(labels ? { fields: ['name', 'description', 'colors', 'artPalette', 'typography', 'shape', 'outline',
          'sounds', 'scheme', 'avatar', 'icons', 'patternOpacity', 'motion', 'celebration', 'sets', 'level', 'ambient', 'stickerRim', 'illustrationMascots'] } : {}),
        allowPinned };
      const next = await call(role === 'teacher' ? D.teacherWords : D.adminWords, input);
      if (cacheEntry !== qc.getQueryCache().find({ queryKey: latestKey, exact: true })) return;
      qc.setQueryData(['sensitive', 'look-words-result', role, next.id], next);
      qc.setQueryData(latestKey, { id: next.id });
      onPreview(null);
      void availability.refetch();
    } catch (err) {
      setError(err);
      onLag();
    } finally { locked.current = false; setStarting(false); }
  };
  return <details className="cc-disclosure cc-look-words" ref={disclosure}>
    <summary ref={summary}>{t('lookEditor.words')}</summary>
    <div className="cc-stack">
      {availability.isPending ? <p role="status">{t('common.loading')}</p> : !open ?
        <p>{t((availability.data?.wordsReason ?? availability.data?.reason) === 'budget' ? 'themeDesign.closed.budget' : 'lookEditor.noChat')}</p> : <>
        <p>{t('lookEditor.wordsAllowance', { count: availability.data?.messagesLeft ?? t('lookEditor.noDailyLimit') })}</p>
        <TextArea label={t('lookEditor.wordsLabel')} value={description} onChange={setDescription} rows={2} maxLength={1600}
          description={t('themeDesign.noNames')} placeholder={t('lookEditor.wordsExample', {
            bells: optionName(t, 'bells'), chimes: optionName(t, 'chimes'),
          })} />
        <label className="cc-look-check"><input type="checkbox" checked={labels} onChange={(e) => setLabels(e.currentTarget.checked)} />
          {t('lookEditor.wordsLabels')}</label>
        <div><Button isDisabled={disabled || busy || !description.trim()} onPress={() => void start()}>{t('lookEditor.ask')}</Button></div>
      </>}
      {busy ? <p role="status">{t('themeDesign.working')}</p> : null}
      {error ? <Alert>{reasonOf(error) === 'NAME_IN_PROMPT' ? t('lookEditor.wordsNoNames') : lookError(t, error)}</Alert> : null}
      {job.isError || latest.isError ? <div><Button onPress={() => { void latest.refetch(); if (jobId) void job.refetch(); }}>{t('themeDesign.tryAgain')}</Button></div> : null}
      {result?.state === 'failed' ? <Alert>{result.failure === 'blockedPins' || result.failure === 'editName' || result.failure === 'lookChanged'
        ? t(`lookEditor.failure.${result.failure}`) : t(`themeDesign.failed.${result.failure}`)}</Alert> : null}
      {(ready?.nameNotChanged || result?.state === 'failed' && result.failure === 'editName') ?
        <div className="cc-stack">{ready?.nameNotChanged ? <p>{t('lookEditor.failure.editName')}</p> : null}
          <div><Button onPress={onName}>{t('lookEditor.goName')}</Button></div>
        </div> : null}
      {kept.length > 0 ? <>
        <p>{t(ready ? 'assistantChat.look.keptPins' : 'assistantChat.look.blockingPins', {
          fields: kept.map((path) => qualifiedFieldName(t, path)).join(', '),
        })}</p>
        {open ? <div><Button isDisabled={disabled || busy || !description.trim()} onPress={() => void start(true)}>{t('lookEditor.allowPins')}</Button></div> : null}
        {open && !description.trim() ? <p>{t('lookEditor.repeatWords')}</p> : null}
      </> : null}
      {ready ? <>
        <p>{t('lookEditor.proposal')}</p>
        {ready.changed.length ? <ul>{ready.changed.map((path) => <li key={path}>{qualifiedFieldName(t, path)}</li>)}</ul> : <p>{t('lookEditor.noDifferences')}</p>}
        {stale ? <p role="status">{t('lookEditor.failure.lookChanged')}</p> : null}
        <div className="cc-row">
          <Button isDisabled={stale} aria-pressed={Boolean(proposal)} onPress={() => onPreview(proposal ? null : ready.look)}>
            {t(proposal ? 'lookEditor.showBefore' : 'lookEditor.showAfter')}
          </Button>
          {confirmDark && !stale && !disabled ? <InlineConfirmButton key={ready.id} variant="primary" destructive={false}
            message={t('lookEditor.darkWarn')} confirmLabel={t('lookEditor.useProposal')} cancelLabel={t('common.cancel')}
            onConfirm={useProposal}>{t('lookEditor.useProposal')}</InlineConfirmButton> :
            <Button variant="primary" isDisabled={stale || disabled} onPress={useProposal}>{t('lookEditor.useProposal')}</Button>}
          <Button onPress={() => { writeLookTab(dismissKey, ready.id); setLeft(ready.id); onPreview(null); summary.current?.focus(); }}>{t('lookEditor.leaveProposal')}</Button>
        </div>
      </> : null}
    </div>
  </details>;
}
