/**
 * The Class Points privileges list in the teacher area (S38b, D-222; PIN-gated in classroom mode, "Today"
 * group; its menu tile carries the number waiting). A child who reaches a privilege step is put on the owed
 * list; the teacher plans the day and ticks it off: waiting, planned, done. A reward she took away is not
 * here (it comes back when she gives it back). Nothing is planned or done by itself.
 */
import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import * as S from '../../../shared/contracts/classPointsSteps.ts';
import * as School from '../../../shared/contracts/school.ts';
import { formatDay, pickText } from '../../../shared/i18n/index.ts';
import { call } from '../../lib/api.ts';
import { useI18n } from '../../lib/i18n.tsx';
import { SENSITIVE } from '../../lib/queryClient.ts';
import { useRun } from '../../lib/useRun.ts';
import type { TeacherPageSearch } from '../../modules/types.ts';
import { Button } from '../../ui/Button.tsx';
import { DialogActions, Modal } from '../../ui/Dialog.tsx';
import { Alert, EmptyState } from '../../ui/Feedback.tsx';
import { Select, TextField } from '../../ui/Fields.tsx';
import { IconCalendar, IconCheck, IconClock, IconTrophy } from '../../ui/icons.tsx';
import { StudentName } from '../../ui/StudentName.tsx';

const ALL = [SENSITIVE, 'teacher', 'classPoints'] as const;
const privilegesKey = (contextId: string) => [...ALL, 'privileges', contextId] as const;
/** The tile badge's count (a background poll, PIN-7); the same key as in the manifest. */
export const OWED_COUNT_KEY = [...ALL, 'privileges-owed'] as const;
const CONTEXTS_KEY = ['classroom', 'contexts'] as const;

function PlanDialog({ item, today, onClose }: { item: S.PrivilegeItem; today: string; onClose: () => void }) {
  const { t } = useI18n();
  const run = useRun();
  const [date, setDate] = useState(item.plannedDate ?? today);
  const valid = /^\d{4}-\d{2}-\d{2}$/u.test(date) && date >= today;
  return (
    <Modal isOpen onOpenChange={(v) => (v ? null : onClose())} title={t('classPoints.priv.planTitle', { name: item.fullName })} testId="points-plan-dialog">
      <TextField label={t('classPoints.priv.day')} type="date" value={date} onChange={setDate} autoFocus data-testid="points-plan-date" />
      <DialogActions>
        <Button onPress={onClose}>{t('common.cancel')}</Button>
        <Button
          variant="primary"
          isDisabled={!valid}
          onPress={() => void run(() => call(S.setPrivilegeState, { reachedId: item.reachedId, state: 'planned', date }), { success: t('common.saved'), invalidate: [ALL] }).then((r) => (r ? onClose() : undefined))}
          data-testid="points-plan-save"
        >
          {t('common.save')}
        </Button>
      </DialogActions>
    </Modal>
  );
}

function Row({ item, today, contextId, onPlan }: { item: S.PrivilegeItem; today: string; contextId: string; onPlan: (i: S.PrivilegeItem) => void }) {
  const { t, locale } = useI18n();
  const run = useRun();
  const set = (state: S.PrivilegeState, date?: string) => void run(() => call(S.setPrivilegeState, { reachedId: item.reachedId, state, ...(date ? { date } : {}) }), { success: t('common.saved'), invalidate: [ALL] });
  const text = pickText(item.label, locale);
  return (
    <li className="cc-row cc-points-priv-row" data-state={item.state} data-testid="points-priv-row">
      <IconTrophy />
      <span>
        <strong><StudentName id={item.studentId} name={item.fullName} contextId={contextId} /></strong> · {text} <span className="cc-muted">({t('classPoints.cardTotal', { count: item.threshold })})</span>
        <br />
        <span className="cc-muted">
          {item.state === 'planned' && item.plannedDate ? t('classPoints.priv.plannedFor', { day: formatDay(item.plannedDate, locale) }) : null}
          {item.state === 'done' && item.doneDate ? t('classPoints.priv.doneOn', { day: formatDay(item.doneDate, locale) }) : null}
        </span>
      </span>
      <span className="cc-push-right cc-row">
        {item.state === 'owed' ? (
          <>
            <Button size="small" variant="primary" onPress={() => onPlan(item)} aria-label={t('classPoints.priv.planNamed', { name: item.fullName })} data-testid="points-priv-plan">
              <IconCalendar />
              {t('classPoints.priv.plan')}
            </Button>
            <Button size="small" onPress={() => set('done', today)} aria-label={t('classPoints.priv.doneNamed', { name: item.fullName })} data-testid="points-priv-done">
              <IconCheck />
              {t('classPoints.priv.done')}
            </Button>
          </>
        ) : null}
        {item.state === 'planned' ? (
          <>
            <Button size="small" variant="primary" onPress={() => set('done', today)} aria-label={t('classPoints.priv.doneNamed', { name: item.fullName })} data-testid="points-priv-done">
              <IconCheck />
              {t('classPoints.priv.done')}
            </Button>
            <Button size="small" onPress={() => onPlan(item)} aria-label={t('classPoints.priv.changeDayNamed', { name: item.fullName })} data-testid="points-priv-change-day">
              {t('classPoints.priv.changeDay')}
            </Button>
          </>
        ) : null}
        {item.state === 'done' ? (
          <Button size="small" onPress={() => set('owed')} aria-label={t('classPoints.priv.notDoneNamed', { name: item.fullName })} data-testid="points-priv-undo">
            {t('classPoints.priv.notDone')}
          </Button>
        ) : null}
      </span>
    </li>
  );
}

function PrivilegesPanel({ contextId }: { contextId: string }) {
  const { t } = useI18n();
  const q = useQuery({ queryKey: privilegesKey(contextId), queryFn: () => call(S.listPrivileges, { contextId }) });
  const [planning, setPlanning] = useState<S.PrivilegeItem | null>(null);
  if (!q.data) return <p className="cc-muted">{t('common.loading')}</p>;
  const d = q.data;
  if (!d.enabled) return <Alert kind="warning">{t('classPoints.moduleOff')}</Alert>;
  const section = (state: S.PrivilegeState, Icon: typeof IconClock, title: string, none: string) => {
    const list = d.items.filter((i) => i.state === state);
    return (
      <section className="cc-card cc-stack" aria-labelledby={`cc-priv-${state}`} data-testid={`points-priv-${state}`}>
        <h2 className="cc-h2" id={`cc-priv-${state}`}>
          <Icon /> {title} <span className="cc-muted">({list.length})</span>
        </h2>
        {list.length ? (
          <ul className="cc-stack">
            {list.map((i) => (
              <Row key={i.reachedId} item={i} today={d.today} contextId={contextId} onPlan={setPlanning} />
            ))}
          </ul>
        ) : (
          <p className="cc-muted">{none}</p>
        )}
      </section>
    );
  };
  return (
    <div className="cc-stack">
      <p className="cc-muted">{t('classPoints.priv.intro')}</p>
      {section('owed', IconClock, t('classPoints.priv.owed'), t('classPoints.priv.owedNone'))}
      {section('planned', IconCalendar, t('classPoints.priv.planned'), t('classPoints.priv.plannedNone'))}
      {section('done', IconCheck, t('classPoints.priv.doneList'), t('classPoints.priv.doneNone'))}
      {planning ? <PlanDialog item={planning} today={d.today} onClose={() => setPlanning(null)} /> : null}
    </div>
  );
}

export function ClassPointsPrivilegesPage({ search }: { search: TeacherPageSearch }) {
  const { t, locale } = useI18n();
  const contexts = useQuery({ queryKey: CONTEXTS_KEY, queryFn: () => call(School.myContexts, {}) });
  const list = contexts.data?.contexts.filter((c) => c.modules.classPoints === true) ?? [];
  const [picked, setPicked] = useState<string>(search.contextId ?? '');
  const ctx = list.find((c) => c.id === picked) ?? list[0];
  return (
    <main className="cc-page cc-stack" data-testid="points-privileges-page">
      <h1 className="cc-h1">{t('classPoints.priv.title')}</h1>
      {contexts.isSuccess && !ctx ? <EmptyState title={t('classPoints.priv.noClasses')} /> : null}
      {ctx ? (
        <>
          <Select label={t('teacher.chooseClass')} items={list.map((c) => ({ id: c.id, label: `${c.className} · ${pickText(c.subjectName, locale)}` }))} value={ctx.id} onChange={setPicked} />
          <PrivilegesPanel key={ctx.id} contextId={ctx.id} />
        </>
      ) : null}
    </main>
  );
}
