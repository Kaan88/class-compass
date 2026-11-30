/**
 * The Class Points reward steps editor in the teacher area (S38b, D-221; PIN-gated in classroom mode, setup
 * group): one ladder per class+subject, the same for every child. A step has a number of points and a kind: a
 * character step (opens pictures) or a privilege step (text in the class's
 * languages, such as "Sit next to a friend"). A step added or lowered below points some children already have
 * is reached by them at once, quietly (no celebration): the dialog says how many before it saves. A kind
 * cannot change once a child has reached the step (remove it and add a new one). Removing a step keeps what
 * children reached with it. Nothing repeats by itself after the last step: the teacher adds more.
 */
import { useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import type { z } from 'zod';
import { MAX_LIVE_STEPS, STEP_THRESHOLD_MAX } from '../../../shared/classPoints.ts';
import { listCharacters, teacherCharacterImage } from '../../../shared/contracts/classPointCharacters.ts';
import * as S from '../../../shared/contracts/classPointsSteps.ts';
import type { LocalizedTextValue } from '../../../shared/contracts/define.ts';
import * as School from '../../../shared/contracts/school.ts';
import { pickText } from '../../../shared/i18n/index.ts';
import { call, urlFor } from '../../lib/api.ts';
import { errorText, reasonOf } from '../../lib/errors.ts';
import { showToast } from '../../lib/toast.ts';
import { useI18n } from '../../lib/i18n.tsx';
import { SENSITIVE } from '../../lib/queryClient.ts';
import { useRun } from '../../lib/useRun.ts';
import { CHARACTER_LIBRARY_KEY } from '../../modules/classPoints/classPointsClient.ts';
import type { TeacherPageSearch } from '../../modules/types.ts';
import { Button } from '../../ui/Button.tsx';
import { DialogActions, Modal } from '../../ui/Dialog.tsx';
import { Alert, EmptyState } from '../../ui/Feedback.tsx';
import { Select, TextField } from '../../ui/Fields.tsx';
import { IconArchive, IconImage, IconPencil, IconPlus, IconTrophy } from '../../ui/icons.tsx';
import { LangFields, useEditorLocales } from '../../ui/LangFields.tsx';

const ALL = [SENSITIVE, 'teacher', 'classPoints'] as const;
const stepsKey = (contextId: string) => [...ALL, 'steps', contextId] as const;
const CONTEXTS_KEY = ['classroom', 'contexts'] as const;

/** What a step gives, in words: a privilege its text, a character step "New characters". */
export function stepWords(t: ReturnType<typeof useI18n>['t'], locale: 'en' | 'tr', step: { kind: S.StepKind; label: LocalizedTextValue }): string {
  return step.kind === 'privilege' ? pickText(step.label, locale) : t('classPoints.steps.characterWords');
}

type Patch = Partial<Omit<z.infer<typeof S.updatePointStep.input>, 'stepId'>>;
const sameIds = (a: readonly string[], b: readonly string[]) => a.length === b.length && [...a].sort().every((id, i) => id === [...b].sort()[i]);
const sameWords = (a: LocalizedTextValue, b: LocalizedTextValue) => (a.en ?? '').trim() === (b.en ?? '').trim() && (a.tr ?? '').trim() === (b.tr ?? '').trim();

function StepEditor({ contextId, step, onClose }: { contextId: string; step: S.PointStep | null; onClose: () => void }) {
  const { t, locale } = useI18n();
  const run = useRun();
  const qc = useQueryClient();
  // A removed step takes one change only: its pictures (so a character step can be fixed before it is used again).
  const removed = step?.archived === true;
  const locales = useEditorLocales([contextId]);
  const [points, setPoints] = useState(String(step?.threshold ?? ''));
  const [kind, setKind] = useState<S.StepKind>(step?.kind ?? 'privilege');
  const [label, setLabel] = useState<LocalizedTextValue>(step?.label ?? {});
  const [pictureIds, setPictureIds] = useState(step?.pictureIds ?? []);
  const library = useQuery({ queryKey: CHARACTER_LIBRARY_KEY, queryFn: () => call(listCharacters, {}), enabled: kind === 'character' });
  const pictures = library.data?.pictures.filter((p) => !p.archived || pictureIds.includes(p.id)) ?? [];
  const selectedIds = pictures.filter((p) => pictureIds.includes(p.id)).map((p) => p.id);
  const groups = new Map(library.data?.groups.map((g) => [g.id, pickText(g.name, locale)]));
  const threshold = Number.parseInt(points, 10);
  const validPoints = Number.isInteger(threshold) && threshold >= 1 && threshold <= STEP_THRESHOLD_MAX && String(threshold) === points.trim();
  // Before it saves: is the number free, and how many children reach the step at once (quietly)?
  const preview = useQuery({
    queryKey: [...ALL, 'steps-preview', contextId, step?.id ?? 'new', threshold],
    queryFn: () => call(S.previewPointStep, { contextId, threshold, ...(step ? { stepId: step.id } : {}) }),
    enabled: validPoints && !removed,
  });
  const hasText = Boolean(label.en?.trim() || label.tr?.trim());
  const kindLocked = (step?.reachedBy ?? 0) > 0;
  const hasLivePicture = pictures.some((p) => !p.archived && selectedIds.includes(p.id));
  // Save waits for a successful preview of the number in the box: the number is free, and the teacher has seen how many children reach
  // the step at once (a failed or pending preview is never a reason to save blind; Astra review 2026-11-30).
  const previewed = removed || (validPoints && preview.isSuccess && preview.data.available);
  const valid = previewed && (kind === 'character' ? library.isSuccess && hasLivePicture : hasText);
  const save = async () => {
    // Send only what this editor changed: a list of pictures built on an older state must never be written back (D-223).
    const patch: Patch = {};
    if (step) {
      if (!removed && threshold !== step.threshold) patch.threshold = threshold;
      if (!removed && kind !== step.kind) patch.kind = kind;
      if (!removed && kind === 'privilege' && !sameWords(label, step.label)) patch.label = label;
      if (kind === 'character' && (removed || kind !== step.kind || !sameIds(selectedIds, step.pictureIds))) {
        patch.pictureIds = selectedIds;
        patch.pictureVersion = step.pictureVersion;
      }
      // A kind change replaces the pictures too (a character step's are cleared), so it names the version the editor opened with (D-223).
      if (patch.kind !== undefined && patch.pictureVersion === undefined) patch.pictureVersion = step.pictureVersion;
      if (!Object.keys(patch).length) return onClose();
    }
    let stale = false;
    const r = await run(async () => {
      try {
        return step
          ? await call(S.updatePointStep, { stepId: step.id, ...patch })
          : await call(S.createPointStep, { contextId, threshold, kind, label: kind === 'privilege' ? label : {}, pictureIds: kind === 'character' ? selectedIds : [] });
      } catch (err) {
        stale = reasonOf(err) === 'STEP_CHANGED';
        throw err;
      }
    }, { success: t('common.saved'), invalidate: [ALL] });
    if (!r) {
      if (stale) {
        void qc.invalidateQueries({ queryKey: ALL });
        onClose();
      }
      return;
    }
    if (r.quietly > 0) showToast({ message: t('classPoints.steps.reachedAtOnce', { count: r.quietly }), kind: 'info' });
    onClose();
  };
  return (
    <Modal isOpen onOpenChange={(v) => (v ? null : onClose())} title={t(removed ? 'classPoints.steps.editPictures' : step ? 'classPoints.steps.edit' : 'classPoints.steps.add')} size="wide" testId="points-step-dialog" closeButton>
      <div className="cc-stack">
        <div className="cc-row">
          <TextField label={t('classPoints.steps.points')} value={points} onChange={setPoints} inputMode="numeric" description={t('classPoints.steps.pointsHint', { max: STEP_THRESHOLD_MAX })} errorMessage={preview.data?.available === false ? t('classPoints.steps.taken') : null} data-testid="points-step-points" isDisabled={removed} />
          <Select
            label={t('classPoints.steps.kind')}
            items={[
              { id: 'privilege', label: t('classPoints.steps.kindPrivilege') },
              { id: 'character', label: t('classPoints.steps.kindCharacter') },
            ]}
            value={kind}
            onChange={(v) => setKind(v as S.StepKind)}
            description={kindLocked ? t('classPoints.steps.kindLocked') : undefined}
            disabled={kindLocked || removed}
          />
        </div>
        {kind === 'privilege' ? (
          <LangFields label={t('classPoints.steps.text')} value={label} onChange={setLabel} locales={locales} description={t('classPoints.rules.classSees')} testId="points-step-text" />
        ) : (
          <fieldset className="cc-stack cc-step-picture-picker">
            <legend>{t('classPoints.steps.pictures')}</legend>
            <p className="cc-muted">{t('classPoints.steps.picturesHint', { max: S.STEP_PICTURES_MAX })}</p>
            {library.isPending ? <p role="status">{t('common.loading')}</p> : null}
            {library.error ? <Alert>{errorText(t, library.error)}</Alert> : null}
            {library.isSuccess && !pictures.length ? <p>{t('classPoints.steps.noPictures')}</p> : null}
            {selectedIds.length > 0 && !hasLivePicture ? <Alert kind="warning">{t('error.STEP_PICTURES_REQUIRED')}</Alert> : null}
            <div className="cc-step-pictures">
              {pictures.map((p) => {
                const selected = pictureIds.includes(p.id);
                const group = p.characterId ? groups.get(p.characterId) : undefined;
                return (
                  <label key={p.id} className="cc-character-check cc-step-picture">
                    <input type="checkbox" checked={selected} disabled={!selected && selectedIds.length >= S.STEP_PICTURES_MAX}
                      onChange={(e) => {
                        const checked = e.target.checked;
                        setPictureIds((ids) => checked ? [...ids, p.id] : ids.filter((id) => id !== p.id));
                      }} />
                    <img className="cc-character-art" src={urlFor(teacherCharacterImage, { pictureId: p.id })} alt="" loading="lazy" />
                    <span>
                      {pickText(p.name, locale)}
                      {group && p.stage !== null ? <small>{t('classPoints.character.stageLabel', { name: group, stage: p.stage })}</small> : null}
                      {p.archived ? <small>{t('classPoints.character.archivedStatus')}</small> : null}
                    </span>
                  </label>
                );
              })}
            </div>
          </fieldset>
        )}
        {preview.isError ? <Alert>{errorText(t, preview.error)}</Alert> : null}
        {validPoints && !removed && preview.isPending ? <p className="cc-muted" role="status">{t('common.loading')}</p> : null}
        {preview.data && preview.data.children > 0 ? (
          <Alert kind="warning">
            <span data-testid="points-step-quiet">{t('classPoints.steps.quietWarning', { count: preview.data.children })}</span>
          </Alert>
        ) : null}
      </div>
      <DialogActions>
        <Button onPress={onClose}>{t('common.cancel')}</Button>
        <Button variant="primary" isDisabled={!valid} onPress={() => void save()} data-testid="points-step-save">
          {t('common.save')}
        </Button>
      </DialogActions>
    </Modal>
  );
}

function StepRow({ step, onEdit, onArchive }: { step: S.PointStep; onEdit: () => void; onArchive: () => void }) {
  const { t, locale } = useI18n();
  const words = stepWords(t, locale, step);
  return (
    <li className="cc-row cc-points-step-row" data-kind={step.kind} data-archived={step.archived ? '' : undefined} data-testid="points-step-row">
      {step.kind === 'privilege' ? <IconTrophy /> : <IconImage />}
      <strong>{t('classPoints.cardTotal', { count: step.threshold })}</strong>
      <span>
        <span className="cc-chip">{t(step.kind === 'privilege' ? 'classPoints.steps.kindPrivilege' : 'classPoints.steps.kindCharacter')}</span> {words}
      </span>
      {step.reachedBy > 0 ? <span className="cc-muted">{t('classPoints.steps.reachedBy', { count: step.reachedBy })}</span> : null}
      <span className="cc-push-right cc-row">
        {step.archived && step.kind !== 'character' ? null : (
          <Button size="small" onPress={onEdit} aria-label={t(step.archived ? 'classPoints.steps.editPicturesNamed' : 'classPoints.steps.editNamed', { count: step.threshold })} data-testid="points-step-edit">
            <IconPencil />
            {t(step.archived ? 'classPoints.steps.editPictures' : 'common.edit')}
          </Button>
        )}
        <Button size="small" onPress={onArchive} aria-label={t(step.archived ? 'classPoints.steps.useAgainNamed' : 'classPoints.steps.removeNamed', { count: step.threshold })} data-testid="points-step-archive">
          {step.archived ? null : <IconArchive />}
          {t(step.archived ? 'classPoints.rules.useAgain' : 'classPoints.rules.remove')}
        </Button>
      </span>
    </li>
  );
}

function StepsPanel({ contextId }: { contextId: string }) {
  const { t } = useI18n();
  const run = useRun();
  const q = useQuery({ queryKey: stepsKey(contextId), queryFn: () => call(S.listPointSteps, { contextId }) });
  const [editing, setEditing] = useState<S.PointStep | 'new' | null>(null);
  const [restoring, setRestoring] = useState<{ step: S.PointStep; children: number } | null>(null);
  if (!q.data) return <p className="cc-muted">{t('common.loading')}</p>;
  const { enabled, steps } = q.data;
  if (!enabled) return <Alert kind="warning">{t('classPoints.moduleOff')}</Alert>;
  const live = steps.filter((s) => !s.archived);
  const removed = steps.filter((s) => s.archived);
  const setArchived = (step: S.PointStep) =>
    void run(() => call(S.setPointStepArchived, { stepId: step.id, archived: !step.archived }), { invalidate: [ALL] }).then((r) => {
      if (r && r.quietly > 0) showToast({ message: t('classPoints.steps.reachedAtOnce', { count: r.quietly }), kind: 'info' });
    });
  // Bringing a removed step back can lift children over it at once: the teacher sees how many first, and a failed preview restores nothing.
  const archive = (step: S.PointStep) => {
    if (!step.archived) return setArchived(step);
    void run(() => call(S.previewPointStep, { contextId, threshold: step.threshold, stepId: step.id })).then((p) => {
      if (!p) return;
      if (!p.available) return showToast({ message: t('classPoints.steps.taken'), kind: 'error' });
      if (p.children > 0) return setRestoring({ step, children: p.children });
      setArchived(step);
    });
  };
  return (
    <div className="cc-stack">
      <div className="cc-row">
        <Button variant="primary" onPress={() => setEditing('new')} isDisabled={live.length >= MAX_LIVE_STEPS} data-testid="points-step-add">
          <IconPlus />
          {t('classPoints.steps.add')}
        </Button>
      </div>
      <p className="cc-muted">{t('classPoints.steps.intro')}</p>
      <section className="cc-card cc-stack" aria-labelledby="cc-points-steps-title">
        <h2 className="cc-h2" id="cc-points-steps-title">
          {t('classPoints.steps.ladder')} <span className="cc-muted">({live.length}/{MAX_LIVE_STEPS})</span>
        </h2>
        {live.length ? (
          <ol className="cc-stack" data-testid="points-steps-list">
            {live.map((s) => (
              <StepRow key={s.id} step={s} onEdit={() => setEditing(s)} onArchive={() => archive(s)} />
            ))}
          </ol>
        ) : (
          <p className="cc-muted">{t('classPoints.steps.none')}</p>
        )}
        <p className="cc-muted">{t('classPoints.steps.keeps')}</p>
      </section>
      {removed.length ? (
        <details className="cc-disclosure" data-testid="points-steps-removed">
          <summary>{t('classPoints.steps.removed', { count: removed.length })}</summary>
          <ul className="cc-stack">
            {removed.map((s) => (
              <StepRow key={s.id} step={s} onEdit={() => setEditing(s)} onArchive={() => archive(s)} />
            ))}
          </ul>
        </details>
      ) : null}
      {restoring ? (
        <Modal isOpen onOpenChange={(v) => (v ? null : setRestoring(null))} title={t('classPoints.rules.useAgain')} testId="points-step-restore">
          <Alert kind="warning">
            <span data-testid="points-step-restore-quiet">{t('classPoints.steps.quietWarning', { count: restoring.children })}</span>
          </Alert>
          <DialogActions>
            <Button onPress={() => setRestoring(null)}>{t('common.cancel')}</Button>
            <Button variant="primary" onPress={() => { const st = restoring.step; setRestoring(null); setArchived(st); }} data-testid="points-step-restore-ok">
              {t('classPoints.rules.useAgain')}
            </Button>
          </DialogActions>
        </Modal>
      ) : null}
      {editing ? <StepEditor contextId={contextId} step={editing === 'new' ? null : editing} onClose={() => setEditing(null)} /> : null}
    </div>
  );
}

export function ClassPointsStepsPage({ search }: { search: TeacherPageSearch }) {
  const { t, locale } = useI18n();
  const contexts = useQuery({ queryKey: CONTEXTS_KEY, queryFn: () => call(School.myContexts, {}) });
  const list = contexts.data?.contexts ?? [];
  const [picked, setPicked] = useState<string>(search.contextId ?? '');
  const ctx = list.find((c) => c.id === picked) ?? list[0];
  return (
    <main className="cc-page cc-stack" data-testid="points-steps-page">
      <h1 className="cc-h1">{t('classPoints.steps.title')}</h1>
      {contexts.isSuccess && !ctx ? <EmptyState title={t('classroom.noClasses.title')} /> : null}
      {ctx ? (
        <>
          <Select label={t('teacher.chooseClass')} items={list.map((c) => ({ id: c.id, label: `${c.className} · ${pickText(c.subjectName, locale)}` }))} value={ctx.id} onChange={setPicked} />
          <StepsPanel key={ctx.id} contextId={ctx.id} />
        </>
      ) : null}
    </main>
  );
}
