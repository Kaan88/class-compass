/**
 * The Class Points rules editor in the teacher area (S38a, D-219; PIN-gated in classroom mode, setup
 * group). A rule is a named reason with a value from -10 to +10, never 0: names in the class's languages
 * (LangFields), an existing picture, reorder, remove (archive) and use again, copy from another of the
 * teacher's classes. At most 8 plus and 8 minus rules are in use. A new value counts for points given
 * from then on; points already given keep theirs.
 */
import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { BADGE_ICONS, type BadgeIcon } from '../../../shared/achievements.ts';
import { MAX_ACTIVE_RULES_PER_SIGN, RULE_VALUE_MAX, signedValue } from '../../../shared/classPoints.ts';
import * as P from '../../../shared/contracts/classPoints.ts';
import type { LocalizedTextValue } from '../../../shared/contracts/define.ts';
import * as School from '../../../shared/contracts/school.ts';
import { pickText, type MessageKey } from '../../../shared/i18n/index.ts';
import { call } from '../../lib/api.ts';
import { useI18n } from '../../lib/i18n.tsx';
import { SENSITIVE } from '../../lib/queryClient.ts';
import { useRun } from '../../lib/useRun.ts';
import { RuleIcon } from '../../modules/classPoints/GiveScreen.tsx';
import type { TeacherPageSearch } from '../../modules/types.ts';
import { Button } from '../../ui/Button.tsx';
import { DialogActions, Modal } from '../../ui/Dialog.tsx';
import { Alert, EmptyState } from '../../ui/Feedback.tsx';
import { Select } from '../../ui/Fields.tsx';
import { IconArchive, IconDown, IconPencil, IconPlus, IconUp } from '../../ui/icons.tsx';
import { LangFields, useEditorLocales } from '../../ui/LangFields.tsx';

const ALL = [SENSITIVE, 'teacher', 'classPoints'] as const;
const rulesKey = (contextId: string) => [...ALL, 'rules', contextId] as const;
const CONTEXTS_KEY = ['classroom', 'contexts'] as const;

const VALUES = [...Array.from({ length: RULE_VALUE_MAX }, (_, i) => i + 1), ...Array.from({ length: RULE_VALUE_MAX }, (_, i) => -(i + 1))];

function RuleEditor({ contextId, rule, onClose }: { contextId: string; rule: P.PointRule | null; onClose: () => void }) {
  const { t, locale } = useI18n();
  const run = useRun();
  const locales = useEditorLocales([contextId]);
  const [label, setLabel] = useState<LocalizedTextValue>(rule?.label ?? {});
  const [icon, setIcon] = useState<BadgeIcon>((rule?.icon as BadgeIcon | undefined) ?? 'star');
  const [value, setValue] = useState(String(rule?.value ?? 1));
  const iconItems = BADGE_ICONS.map((i) => ({ id: i, label: t(`achievements.iconName.${i}` as MessageKey) })).sort((a, b) => a.label.localeCompare(b.label, locale === 'tr' ? 'tr' : 'en'));
  const valid = Boolean(label.en?.trim() || label.tr?.trim());
  const save = async () => {
    const n = Number.parseInt(value, 10);
    const r = await run(
      () =>
        rule
          ? call(P.updatePointRule, { ruleId: rule.id, label: label as { en?: string; tr?: string }, icon, value: n })
          : call(P.createPointRule, { contextId, label: label as { en?: string; tr?: string }, icon, value: n }),
      { success: t('common.saved'), invalidate: [ALL] },
    );
    if (r) onClose();
  };
  return (
    <Modal isOpen onOpenChange={(v) => (v ? null : onClose())} title={t(rule ? 'classPoints.rules.edit' : 'classPoints.rules.add')} size="wide" testId="points-rule-dialog" closeButton>
      <div className="cc-stack">
        <LangFields label={t('classPoints.rules.name')} value={label} onChange={setLabel} locales={locales} description={t('classPoints.rules.classSees')} testId="points-rule-name" />
        <div className="cc-row">
          <Select label={t('classPoints.rules.icon')} items={iconItems} value={icon} onChange={(v) => setIcon(v as BadgeIcon)} />
          <RuleIcon icon={icon} size="2.4rem" />
          <Select label={t('classPoints.rules.value')} items={VALUES.map((v) => ({ id: String(v), label: signedValue(v) }))} value={value} onChange={setValue} description={rule ? t('classPoints.rules.valueHint') : undefined} />
        </div>
      </div>
      <DialogActions>
        <Button onPress={onClose}>{t('common.cancel')}</Button>
        <Button variant="primary" isDisabled={!valid} onPress={() => void save()} data-testid="points-rule-save">
          {t('common.save')}
        </Button>
      </DialogActions>
    </Modal>
  );
}

function RuleRow({ rule, canUp, canDown, onEdit, onMove, onArchive }: { rule: P.PointRule; canUp: boolean; canDown: boolean; onEdit: () => void; onMove: (d: -1 | 1) => void; onArchive: () => void }) {
  const { t, locale } = useI18n();
  const name = pickText(rule.label, locale);
  return (
    <li className="cc-row cc-points-rule-row" data-sign={rule.value > 0 ? 'plus' : 'minus'} data-archived={rule.archived ? '' : undefined} data-testid="points-rule-row">
      <RuleIcon icon={rule.icon} size="1.8rem" />
      <strong>{name}</strong>
      <span className="cc-chip" aria-label={t(rule.value > 0 ? 'classPoints.valuePlus' : 'classPoints.valueMinus', { count: Math.abs(rule.value) })}>
        {signedValue(rule.value)}
      </span>
      <span className="cc-push-right cc-row">
        {rule.archived ? null : (
          <>
            <Button size="small" isDisabled={!canUp} onPress={() => onMove(-1)} aria-label={t('classPoints.rules.moveUp', { name })} data-testid="points-rule-up">
              <IconUp />
            </Button>
            <Button size="small" isDisabled={!canDown} onPress={() => onMove(1)} aria-label={t('classPoints.rules.moveDown', { name })} data-testid="points-rule-down">
              <IconDown />
            </Button>
            <Button size="small" onPress={onEdit} aria-label={t('classPoints.rules.editNamed', { name })} data-testid="points-rule-edit">
              <IconPencil />
              {t('common.edit')}
            </Button>
          </>
        )}
        <Button size="small" onPress={onArchive} aria-label={t(rule.archived ? 'classPoints.rules.useAgainNamed' : 'classPoints.rules.removeNamed', { name })} data-testid="points-rule-archive">
          {rule.archived ? null : <IconArchive />}
          {t(rule.archived ? 'classPoints.rules.useAgain' : 'classPoints.rules.remove')}
        </Button>
      </span>
    </li>
  );
}

function RulesPanel({ contextId, others }: { contextId: string; others: Array<{ id: string; label: string }> }) {
  const { t } = useI18n();
  const run = useRun();
  const q = useQuery({ queryKey: rulesKey(contextId), queryFn: () => call(P.listPointRules, { contextId }) });
  const [editing, setEditing] = useState<P.PointRule | 'new' | null>(null);
  const [from, setFrom] = useState('');
  if (!q.data) return <p className="cc-muted">{t('common.loading')}</p>;
  const { enabled, rules } = q.data;
  const active = rules.filter((r) => !r.archived);
  const removed = rules.filter((r) => r.archived);
  const count = (sign: 1 | -1) => active.filter((r) => Math.sign(r.value) === sign).length;
  const refresh = [rulesKey(contextId)] as const;
  const move = (rule: P.PointRule, d: -1 | 1) => {
    // Swap with the next rule of the same sign, so the two groups keep their own order.
    const same = active.filter((r) => Math.sign(r.value) === Math.sign(rule.value));
    const to = same[same.indexOf(rule) + d];
    if (!to) return;
    const ids = active.map((r) => r.id);
    const [i, j] = [ids.indexOf(rule.id), ids.indexOf(to.id)];
    [ids[i], ids[j]] = [ids[j]!, ids[i]!];
    void run(() => call(P.orderPointRules, { contextId, ruleIds: ids }), { invalidate: [...refresh] });
  };
  const archive = (rule: P.PointRule) => void run(() => call(P.setPointRuleArchived, { ruleId: rule.id, archived: !rule.archived }), { invalidate: [...refresh] });
  const copy = () =>
    void run(() => call(P.copyPointRules, { contextId, fromContextId: from }), { invalidate: [...refresh] }).then((r) => {
      if (r) setFrom('');
    });
  const group = (sign: 1 | -1) => {
    const list = active.filter((r) => Math.sign(r.value) === sign);
    return (
      <section className="cc-points-group cc-card cc-stack" data-sign={sign > 0 ? 'plus' : 'minus'} aria-labelledby={`cc-points-rules-${sign > 0 ? 'plus' : 'minus'}`}>
        <h2 className="cc-h2" id={`cc-points-rules-${sign > 0 ? 'plus' : 'minus'}`}>
          {t(sign > 0 ? 'classPoints.plusGroup' : 'classPoints.minusGroup')} <span className="cc-muted">({list.length}/{MAX_ACTIVE_RULES_PER_SIGN})</span>
        </h2>
        {list.length ? (
          <ul className="cc-stack">
            {list.map((r, i) => (
              <RuleRow key={r.id} rule={r} canUp={i > 0} canDown={i < list.length - 1} onEdit={() => setEditing(r)} onMove={(d) => move(r, d)} onArchive={() => archive(r)} />
            ))}
          </ul>
        ) : (
          <p className="cc-muted">{t('classPoints.rules.none')}</p>
        )}
      </section>
    );
  };
  return (
    <div className="cc-stack">
      {!enabled ? <Alert kind="warning">{t('classPoints.moduleOff')}</Alert> : null}
      {enabled ? (
        <>
          <div className="cc-row">
            <Button variant="primary" onPress={() => setEditing('new')} isDisabled={count(1) >= MAX_ACTIVE_RULES_PER_SIGN && count(-1) >= MAX_ACTIVE_RULES_PER_SIGN} data-testid="points-rule-add">
              <IconPlus />
              {t('classPoints.rules.add')}
            </Button>
            {others.length ? (
              <span className="cc-row cc-push-right">
                <Select label={t('classPoints.rules.copyFrom')} items={others} value={from} onChange={setFrom} placeholder={t('classPoints.rules.chooseClass')} />
                <Button isDisabled={!from} onPress={copy} data-testid="points-rule-copy">
                  {t('classPoints.rules.copy')}
                </Button>
              </span>
            ) : null}
          </div>
          <p className="cc-muted">{t('classPoints.rules.limit', { max: MAX_ACTIVE_RULES_PER_SIGN })}</p>
          {group(1)}
          {group(-1)}
          {removed.length ? (
            <details className="cc-disclosure" data-testid="points-rules-removed">
              <summary>{t('classPoints.rules.removed', { count: removed.length })}</summary>
              <ul className="cc-stack">
                {removed.map((r) => (
                  <RuleRow key={r.id} rule={r} canUp={false} canDown={false} onEdit={() => undefined} onMove={() => undefined} onArchive={() => archive(r)} />
                ))}
              </ul>
            </details>
          ) : null}
        </>
      ) : null}
      {editing ? <RuleEditor contextId={contextId} rule={editing === 'new' ? null : editing} onClose={() => setEditing(null)} /> : null}
    </div>
  );
}

export function ClassPointsRulesPage({ search }: { search: TeacherPageSearch }) {
  const { t, locale } = useI18n();
  const contexts = useQuery({ queryKey: CONTEXTS_KEY, queryFn: () => call(School.myContexts, {}) });
  const list = contexts.data?.contexts ?? [];
  const [picked, setPicked] = useState<string>(search.contextId ?? '');
  const ctx = list.find((c) => c.id === picked) ?? list[0];
  const label = (c: (typeof list)[number]) => `${c.className} · ${pickText(c.subjectName, locale)}`;
  return (
    <main className="cc-page cc-stack" data-testid="points-rules-page">
      <h1 className="cc-h1">{t('classPoints.rules.title')}</h1>
      {contexts.isSuccess && !ctx ? <EmptyState title={t('classroom.noClasses.title')} /> : null}
      {ctx ? (
        <>
          <Select label={t('teacher.chooseClass')} items={list.map((c) => ({ id: c.id, label: label(c) }))} value={ctx.id} onChange={setPicked} />
          <RulesPanel key={ctx.id} contextId={ctx.id} others={list.filter((c) => c.id !== ctx.id && c.modules.classPoints === true).map((c) => ({ id: c.id, label: label(c) }))} />
        </>
      ) : null}
    </main>
  );
}
