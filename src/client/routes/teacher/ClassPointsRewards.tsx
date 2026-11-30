/**
 * The rewards of one child in the Class Points class overview (S38b, D-221; teacher area): what the child
 * reached (a privilege with its state), and "Take away" / "Give back" by hand. Taking away needs a reason
 * only the teacher sees; it changes no points and the reward can be given back. Minus points never take a
 * reward away; only this button does. The reason stays behind "Taken away" (a tap opens it): it is the teacher's own note.
 */
import { useState } from 'react';
import type { QueryKey } from '@tanstack/react-query';
import * as S from '../../../shared/contracts/classPointsSteps.ts';
import { pickText, type MessageKey } from '../../../shared/i18n/index.ts';
import { TAKE_REASON_MIN } from '../../../shared/classPoints.ts';
import { call } from '../../lib/api.ts';
import { useI18n } from '../../lib/i18n.tsx';
import { useRun } from '../../lib/useRun.ts';
import { Button } from '../../ui/Button.tsx';
import { DialogActions, Modal } from '../../ui/Dialog.tsx';
import { TextField } from '../../ui/Fields.tsx';
import { IconImage, IconTrophy } from '../../ui/icons.tsx';

function TakeDialog({ reward, name, invalidate, onClose }: { reward: S.RewardRow; name: string; invalidate: QueryKey; onClose: () => void }) {
  const { t, locale } = useI18n();
  const run = useRun();
  const [reason, setReason] = useState('');
  const words = reward.kind === 'privilege' ? pickText(reward.label, locale) : t('classPoints.steps.characterWords');
  return (
    <Modal isOpen onOpenChange={(v) => (v ? null : onClose())} title={t('classPoints.rewards.takeTitle', { name })} testId="points-take-dialog">
      <p>{t('classPoints.rewards.takeBody', { count: reward.threshold, reward: words })}</p>
      <TextField label={t('classPoints.rewards.reason')} value={reason} onChange={setReason} autoFocus description={t('classPoints.rewards.reasonHint')} data-testid="points-take-reason" />
      <DialogActions>
        <Button onPress={onClose}>{t('common.cancel')}</Button>
        <Button
          variant="danger"
          isDisabled={reason.trim().length < TAKE_REASON_MIN}
          onPress={() => void run(() => call(S.takeAwayReward, { reachedId: reward.reachedId, reason: reason.trim() }), { success: t('classPoints.rewards.taken'), invalidate: [invalidate] }).then((r) => (r ? onClose() : undefined))}
          data-testid="points-take-confirm"
        >
          {t('classPoints.rewards.takeDo')}
        </Button>
      </DialogActions>
    </Modal>
  );
}

/** The reward chips of one child; `invalidate` is the query prefix to refresh after a change. */
export function RewardList({ name, rewards, invalidate }: { name: string; rewards: readonly S.RewardRow[]; invalidate: QueryKey }) {
  const { t, locale } = useI18n();
  const run = useRun();
  const [taking, setTaking] = useState<S.RewardRow | null>(null);
  const names = new Intl.ListFormat(locale, { style: 'long', type: 'conjunction' });
  if (!rewards.length) return <p className="cc-muted cc-points-rewards">{t('classPoints.rewards.none')}</p>;
  return (
    <ul className="cc-points-rewards" aria-label={t('classPoints.rewards.of', { name })} data-testid="points-rewards">
      {rewards.map((r) => {
        const words = r.kind === 'privilege' ? pickText(r.label, locale) : t('classPoints.steps.characterWords');
        const state = r.privilegeState ? t(`classPoints.priv.state.${r.privilegeState}` as MessageKey) : null;
        return (
          <li key={r.reachedId} className="cc-row cc-points-reward" data-taken={r.taken ? '' : undefined} data-testid="points-reward">
            {r.kind === 'privilege' ? <IconTrophy /> : <IconImage />}
            <span>
              {t('classPoints.cardTotal', { count: r.threshold })}: {words}
              {r.pictures.length ? <> · {names.format(r.pictures.map((p) => pickText(p.name, locale)))}</> : null}
              {state && !r.taken ? <span className="cc-chip">{state}</span> : null}
            </span>
            {r.taken ? (
              <details className="cc-disclosure" data-testid="points-reward-taken">
                <summary>{t('classPoints.rewards.takenChip')}</summary>
                <span data-testid="points-reward-reason">{t('classPoints.rewards.reasonLine', { reason: r.takeReason ?? '' })}</span>
              </details>
            ) : null}
            {r.taken ? (
              <Button size="small" onPress={() => void run(() => call(S.giveBackReward, { reachedId: r.reachedId }), { success: t('classPoints.rewards.givenBack'), invalidate: [invalidate] })} aria-label={t('classPoints.rewards.giveBackNamed', { name, count: r.threshold })} data-testid="points-reward-give-back">
                {t('classPoints.rewards.giveBack')}
              </Button>
            ) : (
              <Button size="small" onPress={() => setTaking(r)} aria-label={t('classPoints.rewards.takeNamed', { name, count: r.threshold })} data-testid="points-reward-take">
                {t('classPoints.rewards.take')}
              </Button>
            )}
          </li>
        );
      })}
      {taking ? <TakeDialog reward={taking} name={name} invalidate={invalidate} onClose={() => setTaking(null)} /> : null}
    </ul>
  );
}
