/**
 * Class Points on the classroom student cards (S38a, D-220; S46, D-242). The child's total is a tag in the card's
 * top-right corner (a star and the number, nothing at 0, never a failure state); the corner is kept free while Class
 * Points is on, whatever the totals, so the first point moves nothing. For 30 seconds after a give the "just got"
 * line ("-1 Did not listen": an icon, the signed value and the rule's words where they fit, never colour alone) is
 * drawn over the card's counter row, beside the + button and never over it, and taps pass through it. Neither is
 * part of the card's shape, so nothing on the card or the board moves. A plus fades in and out where motion is
 * allowed; a minus has no animation and no sound. The selected character replaces the avatar in this board view
 * (D-223); the tapped card has its own allow-listed character and total.
 */
import { signedValue } from '../../../shared/classPoints.ts';
import { classroomCharacterImage } from '../../../shared/contracts/classPointCharacters.ts';
import { pickText } from '../../../shared/i18n/index.ts';
import { motionAllowed, useDisplay } from '../../lib/display.ts';
import { useI18n } from '../../lib/i18n.tsx';
import { urlFor } from '../../lib/api.ts';
import type { StudentCardAddon, StudentCardExtras } from '../types.ts';
import { lineEndsAt, useChanges, usePointsState } from './classPointsClient.ts';

export const classPointsCardAddon: StudentCardAddon = {
  key: 'classPoints',
  module: 'classPoints',
  useAddon: (context, _lesson, enabled) => {
    const { t, locale } = useI18n();
    const display = useDisplay();
    const state = usePointsState(context.id);
    const { shown } = useChanges(enabled ? state : null);
    if (!enabled || !state) return null;
    const fade = motionAllowed(display);
    return {
      reservesCorner: true,
      cardProps: (studentId: string): StudentCardExtras => {
        const total = state.totals[studentId] ?? 0;
        // `recent` is newest first: a new give replaces the line.
        const change = shown.find((c) => c.studentIds.includes(studentId));
        const rule = change ? pickText(change.label, locale) : '';
        const pictureId = state.characterPictures?.[studentId];
        return {
          // Positive only, nothing instead of a zero (CONVENTIONS card marks, D-177).
          cornerTag: total > 0 ? { value: total, label: t('classPoints.cardTotalLabel', { count: total }) } : null,
          justGot: change
            ? {
                key: change.batchId,
                sign: change.value < 0 ? 'minus' : 'plus',
                value: signedValue(change.value),
                words: rule,
                label: t('classPoints.cardChange', { value: signedValue(change.value), rule }),
                endsAt: lineEndsAt(change.batchId) ?? Date.now(),
                fade: fade && change.value > 0,
              }
            : null,
          ...(pictureId ? { replacementPictureUrl: urlFor(classroomCharacterImage, { contextId: context.id, pictureId }) } : {}),
        };
      },
    };
  },
};
