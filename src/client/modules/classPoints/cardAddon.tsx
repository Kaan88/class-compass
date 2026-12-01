/**
 * The Class Points marks on the classroom student cards (S38a, D-220): the child's total (a real
 * number from 0 up, never a failure state) and, for 30 seconds after a give, the change line ("-1 Did not
 * listen": an icon, the signed value and the rule's words, never colour alone; the words are left to the
 * accessible name on a small board). No sound and no animation. The selected character replaces the
 * avatar in this board view (D-223); the tapped card has its own allow-listed character and total.
 */
import { signedValue } from '../../../shared/classPoints.ts';
import { classroomCharacterImage } from '../../../shared/contracts/classPointCharacters.ts';
import { pickText } from '../../../shared/i18n/index.ts';
import { useI18n } from '../../lib/i18n.tsx';
import { urlFor } from '../../lib/api.ts';
import type { StudentCardMark } from '../../ui/Students.tsx';
import { IconMinus, IconPlus, IconStar } from '../../ui/icons.tsx';
import type { StudentCardAddon, StudentCardExtras } from '../types.ts';
import { useChanges, usePointsState } from './classPointsClient.ts';

export const classPointsCardAddon: StudentCardAddon = {
  key: 'classPoints',
  module: 'classPoints',
  useAddon: (context, _lesson, enabled) => {
    const { t, locale } = useI18n();
    const state = usePointsState(context.id);
    const { shown } = useChanges(enabled ? state : null);
    if (!enabled || !state) return null;
    return {
      cardProps: (studentId: string): StudentCardExtras => {
        const total = state.totals[studentId] ?? 0;
        const change = shown.find((c) => c.studentIds.includes(studentId));
        const marks: StudentCardMark[] = [];
        // Positive only, nothing instead of a zero (CONVENTIONS card marks, D-177).
        if (total > 0) {
          marks.push({
            key: 'classPoints', Icon: IconStar, value: String(total), words: t('classPoints.cardTotalUnit', { count: total }),
            label: t('classPoints.cardTotalLabel', { count: total }),
          });
        }
        if (change) {
          const rule = pickText(change.label, locale);
          // The sign is the icon's shape (a bar or a cross), the number follows it; the rule's words too where there is room.
          marks.push({
            key: 'classPointsChange',
            Icon: change.value < 0 ? IconMinus : IconPlus,
            value: String(Math.abs(change.value)),
            words: rule,
            label: t('classPoints.cardChange', { value: signedValue(change.value), rule }),
          });
        }
        const pictureId = state.characterPictures?.[studentId];
        return { marks, ...(pictureId ? { replacementPictureUrl: urlFor(classroomCharacterImage, { contextId: context.id, pictureId }) } : {}) };
      },
    };
  },
};
