/**
 * The Class Points class overview in the teacher area (S38a, D-219; PIN-gated in classroom mode): each
 * child's points (name order, never sorted by points, no ranking), reset one child or the whole class
 * (confirmed, audited, undoable for 10 minutes; a reset never deletes anything), and the history of every
 * point given with filters and "Take back" (a void with a reason, audited; the line stays in the history).
 * S38b: under each child the rewards reached, with "Take away" / "Give back" by hand (a reason only she sees).
 */
import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { signedValue } from '../../../shared/classPoints.ts';
import * as P from '../../../shared/contracts/classPoints.ts';
import * as School from '../../../shared/contracts/school.ts';
import { formatDate, pickText } from '../../../shared/i18n/index.ts';
import { ApiError, call } from '../../lib/api.ts';
import { useI18n } from '../../lib/i18n.tsx';
import { SENSITIVE } from '../../lib/queryClient.ts';
import { useRun } from '../../lib/useRun.ts';
import { RuleIcon } from '../../modules/classPoints/GiveScreen.tsx';
import type { TeacherPageSearch } from '../../modules/types.ts';
import { Button } from '../../ui/Button.tsx';
import { DialogActions, Modal } from '../../ui/Dialog.tsx';
import { Alert, EmptyState } from '../../ui/Feedback.tsx';
import { Select, TextField } from '../../ui/Fields.tsx';
import { IconStar, IconUndo } from '../../ui/icons.tsx';
import { Avatar } from '../../ui/Students.tsx';
import { RewardList } from './ClassPointsRewards.tsx';

const ALL = [SENSITIVE, 'teacher', 'classPoints'] as const;
const overviewKey = (contextId: string) => [...ALL, 'overview', contextId] as const;
const historyKey = (contextId: string, studentId: string, sign: string, page: number) => [...ALL, 'history', contextId, studentId, sign, page] as const;
const CONTEXTS_KEY = ['classroom', 'contexts'] as const;

/** One child or the whole class (`student` null): says what a reset does and what it leaves alone. */
function ResetDialog({ contextId, student, onClose }: { contextId: string; student: { id: string; fullName: string } | null; onClose: () => void }) {
  const { t } = useI18n();
  const run = useRun();
  const [busy, setBusy] = useState(false);
  const confirm = async () => {
    setBusy(true);
    const r = await run(() => call(P.resetPoints, { contextId, studentId: student?.id ?? null }), { success: t('classPoints.overview.resetDone'), invalidate: [ALL] });
    setBusy(false);
    if (r) onClose();
  };
  return (
    <Modal isOpen onOpenChange={(v) => (v ? null : onClose())} title={student ? t('classPoints.overview.resetOneTitle', { name: student.fullName }) : t('classPoints.overview.resetAllTitle')} testId="points-reset-dialog" role="alertdialog">
      <p>{student ? t('classPoints.overview.resetOneBody', { name: student.fullName }) : t('classPoints.overview.resetAllBody')}</p>
      <p className="cc-muted">{t('classPoints.overview.resetKeeps')}</p>
      <DialogActions>
        <Button onPress={onClose}>{t('common.cancel')}</Button>
        <Button variant="danger" isDisabled={busy} onPress={() => void confirm()} data-testid="points-reset-confirm">
          {t('classPoints.overview.resetDo')}
        </Button>
      </DialogActions>
    </Modal>
  );
}

function VoidDialog({ line, onClose }: { line: P.PointHistoryLine; onClose: () => void }) {
  const { t, locale } = useI18n();
  const run = useRun();
  const [reason, setReason] = useState('');
  return (
    <Modal isOpen onOpenChange={(v) => (v ? null : onClose())} title={t('classPoints.overview.voidTitle')} testId="points-void-dialog">
      <p>{t('classPoints.overview.voidBody', { name: line.fullName, value: signedValue(line.value), rule: pickText(line.label, locale) })}</p>
      <TextField label={t('classPoints.overview.voidReason')} value={reason} onChange={setReason} autoFocus data-testid="points-void-reason" />
      <DialogActions>
        <Button onPress={onClose}>{t('common.cancel')}</Button>
        <Button
          variant="danger"
          isDisabled={reason.trim().length < 3}
          onPress={() => void run(() => call(P.voidPoint, { eventId: line.eventId, reason: reason.trim() }), { success: t('classPoints.overview.voided'), invalidate: [ALL] }).then((r) => (r ? onClose() : undefined))}
          data-testid="points-void-confirm"
        >
          {t('classPoints.overview.voidDo')}
        </Button>
      </DialogActions>
    </Modal>
  );
}

function History({ contextId, students, studentId, onStudent }: { contextId: string; students: Array<{ id: string; fullName: string }>; studentId: string; onStudent: (id: string) => void }) {
  const { t, locale } = useI18n();
  const run = useRun();
  const [sign, setSign] = useState('');
  const [page, setPage] = useState(1);
  const [voiding, setVoiding] = useState<P.PointHistoryLine | null>(null);
  const q = useQuery({
    queryKey: historyKey(contextId, studentId, sign, page),
    queryFn: () => call(P.classPointsHistory, { contextId, page, ...(studentId ? { studentId } : {}), ...(sign ? { sign: sign as 'plus' | 'minus' } : {}) }),
  });
  const d = q.data;
  const when = (ms: number) => formatDate(ms, locale, d?.timezone ?? 'UTC', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
  return (
    <section className="cc-card cc-stack" aria-labelledby="cc-points-history" data-testid="points-history">
      <h2 className="cc-h2" id="cc-points-history">
        {t('classPoints.overview.history')}
      </h2>
      <div className="cc-row">
        <Select
          label={t('classPoints.overview.filterChild')}
          items={[{ id: '', label: t('classPoints.overview.allChildren') }, ...students.map((s) => ({ id: s.id, label: s.fullName }))]}
          value={studentId}
          onChange={(v) => {
            onStudent(v);
            setPage(1);
          }}
        />
        <Select
          label={t('classPoints.overview.filterSign')}
          items={[
            { id: '', label: t('classPoints.overview.allPoints') },
            { id: 'plus', label: t('classPoints.plusGroup') },
            { id: 'minus', label: t('classPoints.minusGroup') },
          ]}
          value={sign}
          onChange={(v) => {
            setSign(v);
            setPage(1);
          }}
        />
      </div>
      {d && d.resets.length ? (
        <ul className="cc-stack" aria-label={t('classPoints.overview.resets')} data-testid="points-resets">
          {d.resets.map((r) => (
            <li key={r.batchId} className="cc-row" data-undone={r.undoneAt ? '' : undefined}>
              <span>
                {r.fullName ? t('classPoints.overview.resetLineOne', { name: r.fullName, when: when(r.at) }) : t('classPoints.overview.resetLineAll', { count: r.students, when: when(r.at) })}
                {r.undoneAt ? ` · ${t('classPoints.overview.resetUndone')}` : ''}
              </span>
              {r.undoUntil ? (
                <Button size="small" className="cc-push-right" onPress={() => void run(() => call(P.undoPointReset, { batchId: r.batchId }), { success: t('classPoints.overview.resetUndone'), invalidate: [ALL] })} data-testid="points-reset-undo">
                  <IconUndo />
                  {t('classPoints.undo')}
                </Button>
              ) : null}
            </li>
          ))}
        </ul>
      ) : null}
      {d && d.lines.length === 0 ? <p className="cc-muted">{t('classPoints.overview.historyNone')}</p> : null}
      {d && d.lines.length ? (
        <ul className="cc-stack">
          {d.lines.map((l) => (
            <li key={l.eventId} className="cc-row" data-sign={l.value > 0 ? 'plus' : 'minus'} data-voided={l.voidedAt ? '' : undefined} data-testid="points-history-line">
              <RuleIcon icon={l.icon} />
              <span>
                <strong>{l.fullName}</strong> {signedValue(l.value)} {pickText(l.label, locale)} <span className="cc-muted">{when(l.at)}</span>
                {l.voidedAt ? <span className="cc-chip">{l.voidReason ? t('classPoints.overview.takenBackBecause', { reason: l.voidReason }) : t('classPoints.overview.takenBackUndo')}</span> : null}
              </span>
              {l.voidedAt ? null : (
                <Button size="small" className="cc-push-right" onPress={() => setVoiding(l)} data-testid="points-void">
                  {t('classPoints.overview.voidDo')}
                </Button>
              )}
            </li>
          ))}
        </ul>
      ) : null}
      {d && d.pages > 1 ? (
        <div className="cc-row">
          <Button size="small" isDisabled={page <= 1} onPress={() => setPage(page - 1)}>
            {t('common.previous')}
          </Button>
          <span className="cc-muted">{t('classPoints.overview.pageOf', { page: d.page, pages: d.pages })}</span>
          <Button size="small" isDisabled={page >= d.pages} onPress={() => setPage(page + 1)}>
            {t('common.next')}
          </Button>
        </div>
      ) : null}
      {voiding ? <VoidDialog line={voiding} onClose={() => setVoiding(null)} /> : null}
    </section>
  );
}

function OverviewPanel({ contextId }: { contextId: string }) {
  const { t } = useI18n();
  const q = useQuery({ queryKey: overviewKey(contextId), queryFn: () => call(P.classPointsOverview, { contextId }) });
  const [reset, setReset] = useState<{ id: string; fullName: string } | 'all' | null>(null);
  const [historyFor, setHistoryFor] = useState('');
  // A module that is off serves nothing (the server answers FEATURE_DISABLED): say so instead of a spinner.
  if (q.error instanceof ApiError && q.error.code === 'FEATURE_DISABLED') return <Alert kind="warning">{t('classPoints.moduleOff')}</Alert>;
  if (!q.data) return <p className="cc-muted">{t('common.loading')}</p>;
  const d = q.data;
  if (!d.enabled) return <Alert kind="warning">{t('classPoints.moduleOff')}</Alert>;
  return (
    <div className="cc-stack">
      <section className="cc-card cc-stack" aria-labelledby="cc-points-students">
        <div className="cc-panel-head">
          <h2 className="cc-h2 cc-panel-head__title" id="cc-points-students">
            <IconStar />
            <span>{t('classPoints.overview.students')}</span>
          </h2>
          <div className="cc-panel-head__actions">
            <Button variant="danger-outline" isDisabled={d.students.length === 0} onPress={() => setReset('all')} data-testid="points-reset-all">
              {t('classPoints.overview.resetAll')}
            </Button>
          </div>
        </div>
        <p className="cc-muted">{t('classPoints.overview.noRanking')}</p>
        <ul className="cc-stack">
          {d.students.map((s) => (
            <li key={s.id} className="cc-row" data-testid="points-student-row">
              <Avatar name={s.fullName} id={s.id} hue={s.avatarHue} initials={s.initials} size="sm" />
              <strong>{s.fullName}</strong>
              <span className="cc-chip" data-testid="points-total">
                {t('classPoints.cardTotal', { count: s.total })}
              </span>
              <span className="cc-push-right cc-row">
                <Button size="small" onPress={() => setHistoryFor(s.id)} data-testid="points-student-history">
                  {t('classPoints.overview.showHistory')}
                </Button>
                <Button size="small" onPress={() => setReset(s)} aria-label={t('classPoints.overview.resetOneNamed', { name: s.fullName })} data-testid="points-reset-one">
                  {t('classPoints.overview.resetOne')}
                </Button>
              </span>
              <RewardList name={s.fullName} rewards={s.rewards} invalidate={ALL} />
            </li>
          ))}
        </ul>
      </section>
      <History contextId={contextId} students={d.students} studentId={historyFor} onStudent={setHistoryFor} />
      {reset ? <ResetDialog contextId={contextId} student={reset === 'all' ? null : reset} onClose={() => setReset(null)} /> : null}
    </div>
  );
}

export function ClassPointsPage({ search }: { search: TeacherPageSearch }) {
  const { t, locale } = useI18n();
  const contexts = useQuery({ queryKey: CONTEXTS_KEY, queryFn: () => call(School.myContexts, {}) });
  const list = contexts.data?.contexts ?? [];
  const [picked, setPicked] = useState<string>(search.contextId ?? '');
  const ctx = list.find((c) => c.id === picked) ?? list[0];
  return (
    <main className="cc-page cc-stack" data-testid="points-page">
      <h1 className="cc-h1">{t('classPoints.overview.title')}</h1>
      {contexts.isSuccess && !ctx ? <EmptyState title={t('classroom.noClasses.title')} /> : null}
      {ctx ? (
        <>
          <Select label={t('teacher.chooseClass')} items={list.map((c) => ({ id: c.id, label: `${c.className} · ${pickText(c.subjectName, locale)}` }))} value={ctx.id} onChange={setPicked} />
          <OverviewPanel key={ctx.id} contextId={ctx.id} />
        </>
      ) : null}
    </main>
  );
}
