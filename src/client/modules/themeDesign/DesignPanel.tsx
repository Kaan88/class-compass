import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useRef, useState, type ReactNode } from 'react';
import type { z } from 'zod';
import * as D from '../../../shared/contracts/themeDesigns.ts';
import { picturesAvailable, type ThemeLook, type TeacherBuild, type ThemeBuild } from '../../../shared/contracts/themeBuilds.ts';
import { makeSoundPack } from '../../../shared/themePackage/sound.ts';
import { FONT_PRESETS } from '../../../shared/themePackage/presets.ts';
import { pickText } from '../../../shared/i18n/index.ts';
import { call } from '../../lib/api.ts';
import { getDisplay } from '../../lib/display.ts';
import { errorText, reasonOf } from '../../lib/errors.ts';
import { useI18n } from '../../lib/i18n.tsx';
import { sounds, syncSoundSwitches } from '../../themes/index.tsx';
import { Button } from '../../ui/Button.tsx';
import { Alert } from '../../ui/Feedback.tsx';
import { Select, TextArea, TextField } from '../../ui/Fields.tsx';
import { PictureAllowance, ThemeStepHeading } from './ThemeStages.tsx';

type Role = 'admin' | 'teacher';
type Words = z.infer<typeof D.teacherDesign.input>;
type Job = z.infer<typeof D.teacherDesignResult.output>;
const blank: Words = { description: '', scheme: 'light' };
const wordsKey = (role: Role, build?: string) => ['sensitive', 'theme-design-words', role, build ?? null];
const availabilityKey = (role: Role) => ['sensitive', 'theme-design-availability', role];
const jobKey = (role: Role, id: string | null) => ['sensitive', 'theme-design-job', role, id];

export function useDesignAvailability(role: Role, enabled = true) {
  return useQuery({ queryKey: availabilityKey(role), enabled, retry: false,
    queryFn: () => role === 'admin' ? call(D.adminDesignAvailability, {}) : call(D.teacherDesignAvailability, {}) });
}

export function LookPreview({ look }: { look: z.infer<typeof ThemeLook> }) {
  const { t } = useI18n();
  const [audioOff, setAudioOff] = useState(false);
  return <div className="cc-stack" data-testid="theme-look-preview">
    <div className="cc-row" role="group" aria-label={t('themeDesign.colours')}>
      {look.palette.map((colour, index) => <span key={index} title={colour} aria-hidden="true"
        style={{ backgroundColor: colour, outline: '1px solid var(--cc-border-strong)', inlineSize: '2rem', blockSize: '2rem', borderRadius: 'var(--cc-radius-sm)' }} />)}
    </div>
    <p style={{ fontFamily: FONT_PRESETS[look.letters.display], fontWeight: look.letters.weightHeading }}>{t('themeDesign.letterSample')}</p>
    {look.sounds ? <div><Button onPress={() => {
      if (!look.sounds) return;
      const { overrides, ...sound } = look.sounds;
      syncSoundSwitches(getDisplay());
      setAudioOff(!sounds.play(makeSoundPack(sound, overrides).lessonStart));
    }}>{t('themeDesign.trySound')}</Button></div> : null}
    {audioOff ? <p role="status">{t('themeDesign.soundOff')}</p> : null}
  </div>;
}

export function DesignPanel({ role, onCancel, onStarted, onOpenBuild, more, redesignOf }: {
  role: Role;
  onCancel: () => void;
  onStarted: (build: TeacherBuild | ThemeBuild) => void;
  onOpenBuild: (id: string) => void;
  more?: ReactNode;
  redesignOf?: string;
}) {
  const { t, locale } = useI18n();
  const qc = useQueryClient();
  const availability = useDesignAvailability(role);
  const [words, setWords] = useState(() => qc.getQueryData<Words>(wordsKey(role, redesignOf)) ?? blank);
  const [selected, setSelected] = useState<string | null>(null);
  const [excluded, setExcluded] = useState<string | null>(null);
  const [ignoreLatest, setIgnoreLatest] = useState(Boolean(redesignOf));
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const locked = useRef(false);
  const payment = useRef<{ id: string; maker: string; opId: string } | null>(null);
  const candidate = selected ?? (ignoreLatest ? null : availability.data?.latestId ?? null);
  const id = candidate === excluded ? null : candidate;
  const result = useQuery({ queryKey: jobKey(role, id), enabled: Boolean(id && availability.data?.open), retry: false,
    queryFn: () => role === 'admin' ? call(D.adminDesignResult, { id: id! }) : call(D.teacherDesignResult, { id: id! }),
    refetchInterval: (q) => q.state.data?.state === 'designing' && !q.state.error ? 1800 : false,
  });
  const set = (patch: Partial<Words>) => {
    const next = { ...words, ...patch };
    qc.setQueryData(wordsKey(role), next);
    setWords(next);
  };
  const reset = () => {
    setExcluded(id);
    setSelected(null);
    setIgnoreLatest(true);
    setError('');
  };
  const problem = (err: unknown) => {
    if (reasonOf(err) === 'NAME_IN_PROMPT' && err && typeof err === 'object' && 'details' in err) {
      const field = (err.details as { field?: string } | undefined)?.field;
      if (field === 'description' || field === 'mascotHint' || field === 'sceneHint') {
        return t('themes.build.error.NAME_IN_FIELD', { field: t(`themeDesign.${field}`) });
      }
    }
    return errorText(t, err);
  };
  const submit = async (job?: Extract<Job, { state: 'ready' }>) => {
    if (locked.current || (job && (!job.maker || picturesAvailable(job.left) < 1))) return;
    locked.current = true;
    setBusy(true);
    setError('');
    const currentAvailability = () => qc.getQueryCache().find({ queryKey: availabilityKey(role), exact: true });
    const before = currentAvailability();
    try {
      if (job?.maker) {
        const previous = payment.current;
        const opId = previous?.id === job.id && previous.maker === job.maker ? previous.opId : crypto.randomUUID();
        payment.current = { id: job.id, maker: job.maker, opId };
        const input = { id: job.id, maker: job.maker, count: 1 as const, opId };
        const build = role === 'admin' ? await call(D.adminStartDesign, input) : await call(D.teacherStartDesign, input);
        if (currentAvailability() !== before) return;
        void qc.invalidateQueries({ queryKey: availabilityKey(role) });
        onStarted(build);
      } else {
        const input: Words = { description: words.description.trim(), scheme: words.scheme,
          ...(words.mascotHint?.trim() ? { mascotHint: words.mascotHint.trim() } : {}),
          ...(words.sceneHint?.trim() ? { sceneHint: words.sceneHint.trim() } : {}) };
        const next = role === 'admin' ? await call(D.adminDesign, input) : await call(D.teacherDesign, input);
        // PIN lock or sign-out purges the sensitive queries. Don't restore the words afterward.
        if (currentAvailability() !== before) return;
        // Design IDs become build IDs; never use another design's words for a returned build.
        qc.setQueryData(wordsKey(role, next.id), input);
        setIgnoreLatest(false);
        setSelected(next.id);
        qc.setQueryData(jobKey(role, next.id), next);
        void qc.invalidateQueries({ queryKey: availabilityKey(role) });
      }
    } catch (err) {
      setError(problem(err));
      if (job) void result.refetch();
    } finally {
      locked.current = false;
      setBusy(false);
    }
  };

  const data = result.data;
  const PreviewHeading = role === 'teacher' ? 'h3' : 'h4';
  if (!availability.data?.open) return <div className="cc-stack">
    <ThemeStepHeading step="stepDesign" level={role === 'teacher' ? 2 : 3} focus />
    {availability.isPending ? <p role="status">{t('common.loading')}</p> : availability.isError ? <Alert>{problem(availability.error)}</Alert>
      : <p role="status">{t(`themeDesign.closed.${availability.data?.reason ?? 'chatNotReady'}`)}</p>}
    {role === 'admin' && (availability.data?.reason === 'noChat' || availability.data?.reason === 'chatNotReady') ? <div>
      <a href="/admin/ai-tools">{t('themeDesign.connections')}</a>
    </div> : null}
    <div><Button onPress={onCancel}>{t('common.back')}</Button></div>
  </div>;

  return <div className="cc-stack" data-testid="theme-design">
    <ThemeStepHeading step="stepDesign" level={role === 'teacher' ? 2 : 3} focus key={data?.state ?? 'form'} />
    {error || result.isError ? <Alert>{error || problem(result.error)}</Alert> : null}
    {data?.state === 'ready' ? <>
      <PreviewHeading className="cc-h3">{pickText(data.preview.name, locale)}</PreviewHeading>
      <p>{pickText(data.preview.mascot, locale)}</p>
      {data.preview.adaptation ? <p>{pickText(data.preview.adaptation, locale)}</p> : null}
      <LookPreview look={data.preview} />
      <PictureAllowance left={data.left} />
      {!data.maker || picturesAvailable(data.left) < 1 ? <p role="status">{t(!data.maker ? 'assistantChat.flow.makerUnavailable' : 'assistantChat.flow.allowanceUnavailable')}</p> : null}
      <div className="cc-row">
        <Button variant="primary" isPending={busy} isDisabled={!data.maker || picturesAvailable(data.left) < 1 || result.isError}
          onPress={() => void submit(data)}>{t('themeDesign.buyMascot')}</Button>
        <Button isDisabled={busy} onPress={reset}>{t('themeDesign.tryDifferent')}</Button>
        <Button isDisabled={busy} onPress={onCancel}>{t('common.cancel')}</Button>
      </div>
    </> : data?.state === 'designing' || id && result.isPending ? <>
      <p role="status">{t('themeDesign.working')}</p>
      <div><Button onPress={onCancel}>{t('common.close')}</Button></div>
    </> : data?.state === 'started' ? <div className="cc-row">
      <Button onPress={() => onOpenBuild(data.buildId)}>{t('themeDesign.continue')}</Button>
      <Button onPress={reset}>{t('themeDesign.tryDifferent')}</Button>
      <Button onPress={onCancel}>{t('common.back')}</Button>
    </div> : <>
      {data?.state === 'failed' ? <Alert>{t(`themeDesign.failed.${data.failure}`)}</Alert> : null}
      <form className="cc-stack" onSubmit={(event) => { event.preventDefault(); if (words.description.trim()) void submit(); }}>
        <TextArea label={t('themeDesign.description')} value={words.description} onChange={(description) => set({ description })}
          description={t('themes.build.privacy')} isRequired rows={5} maxLength={1600} />
        <div className="cc-row">
          {(['garden', 'workshop', 'night'] as const).map((sample) => <Button key={sample} onPress={() => set({ description: t(`themeDesign.example.${sample}`) })}>
            {t(`themeDesign.exampleName.${sample}`)}
          </Button>)}
        </div>
        <Select label={t('themeDesign.scheme')} value={words.scheme} items={[
          { id: 'light', label: t('themeDesign.light') }, { id: 'dark', label: t('themeDesign.dark') },
        ]} onChange={(scheme) => set({ scheme: scheme === 'dark' ? 'dark' : 'light' })} />
        <TextField label={t('themeDesign.mascotHint')} maxLength={160} value={words.mascotHint ?? ''} onChange={(mascotHint) => set({ mascotHint })} />
        <TextField label={t('themeDesign.sceneHint')} maxLength={160} value={words.sceneHint ?? ''} onChange={(sceneHint) => set({ sceneHint })} />
        <div className="cc-row">
          <Button type="submit" variant="primary" isPending={busy} isDisabled={!words.description.trim()}>{t('themeDesign.design')}</Button>
          <Button isDisabled={busy} onPress={onCancel}>{t('common.cancel')}</Button>
        </div>
      </form>
      {more ? <details className="cc-disclosure"><summary>{t('themeDesign.more')}</summary>{more}</details> : null}
    </>}
  </div>;
}
