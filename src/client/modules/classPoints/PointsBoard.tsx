/**
 * The Class Points box on the classroom board (S45, D-234): what the whole class reads. It shows the last
 * points given in this lesson, big enough for the back of the room: the signed value, the rule's picture
 * and words, and who got them. It has no button: giving points is the dock button's (or the give box's)
 * job, so the box can be as low as one row of the board.
 *
 * The rule 7 exception (D-220) is unchanged: a minus is shown here only for 30 seconds after it was given
 * (`useChanges`), without sound or animation and never by colour alone (a minus icon, the sign and a dashed
 * edge); after that the box shows the lesson's last plus, or the calm "no points yet" line.
 *
 * Nothing is cut inside a word and nothing scrolls (D-200): the box measures itself and picks the fullest
 * form that fits its row: the names, then a count of children, then the value and rule alone, then the
 * value and the rule's picture (the words stay as the accessible name).
 */
import { useRef, useState } from 'react';
import { signedValue } from '../../../shared/classPoints.ts';
import { pickText } from '../../../shared/i18n/index.ts';
import { useI18n } from '../../lib/i18n.tsx';
import { IconMinus, IconPlus, IconStar } from '../../ui/icons.tsx';
import { useLayoutFit } from '../../ui/useLayoutFit.ts';
import { useLessonRoster } from '../lessons/lessonClient.ts';
import type { DashboardSlotProps } from '../types.ts';
import { useChanges, usePointsState } from './classPointsClient.ts';
import { RuleIcon } from './GiveScreen.tsx';

/** Up to three names are said; more are counted. */
const NAMED_MAX = 3;

/** The forms the box can take, fullest first. */
export const BOARD_FORMS = ['names', 'count', 'rule', 'value'] as const;
export type BoardForm = (typeof BOARD_FORMS)[number];

/** The first form whose content fits (`fits` is asked in order); the last one is the floor. */
export function firstFitting(forms: readonly BoardForm[], fits: (form: BoardForm) => boolean): BoardForm {
  for (const f of forms) if (fits(f)) return f;
  return forms[forms.length - 1]!;
}

export function PointsBoard({ context, lesson, presentation }: DashboardSlotProps) {
  const { t, locale } = useI18n();
  const state = usePointsState(context.id);
  const { shown, lastPlus } = useChanges(state);
  const roster = useLessonRoster(context.id, lesson.id).data?.students ?? [];
  const ref = useRef<HTMLElement>(null);
  const [form, setForm] = useState<BoardForm>('names');
  const last = shown[0] ?? lastPlus;
  const nameOf = (id: string) => roster.find((s) => s.id === id)?.fullName ?? '';
  const count = last ? t('classPoints.children', { count: last.studentIds.length }) : '';
  const names = last ? (last.studentIds.length <= NAMED_MAX ? last.studentIds.map(nameOf).filter(Boolean).join(', ') : count) : '';
  const rule = last ? pickText(last.label, locale) : '';
  const fitKey = `${state ? presentation : ''}|${last?.batchId ?? ''}|${names}|${rule}|${count}`;
  useLayoutFit(
    ref,
    (el) => {
      // Measured with transitions off, form by form, before paint (the reduced-motion rule gives every
      // property a tiny transition, and a size read in the middle of one is the old size).
      el.dataset.measuring = '';
      const fits = (f: BoardForm) => {
        el.dataset.form = f;
        return el.scrollHeight <= el.clientHeight + 1 && el.scrollWidth <= el.clientWidth + 1;
      };
      const next = firstFitting(BOARD_FORMS, fits);
      el.dataset.form = next;
      delete el.dataset.measuring;
      setForm(next);
    },
    [fitKey],
  );
  // Parked in the layout's dock list the box is not drawn (the dock skips it too); without state the module is off.
  if (presentation !== 'box' || !state) return null;
  const said = last ? t('classPoints.givenLine', { who: names, value: signedValue(last.value), rule }) : t('classPoints.stripNone');
  return (
    <section ref={ref} className="cc-card cc-points-board" data-form={form} aria-labelledby={`cc-points-board-${context.id}`} data-testid="points-strip">
      <h2 className="cc-points-board__title" id={`cc-points-board-${context.id}`}>
        <IconStar />
        <span className="cc-points-board__name">{t('classPoints.name')}</span>
      </h2>
      {/* The words a screen reader gets are the whole line, whatever form is drawn. */}
      <p className="cc-visually-hidden" role="status" aria-live="polite" data-testid="points-strip-last">
        {said}
      </p>
      {last ? (
        <p className="cc-points-board__last" aria-hidden="true" data-sign={last.value > 0 ? 'plus' : 'minus'} data-testid="points-board-line">
          <span className="cc-points-board__value">
            {last.value > 0 ? <IconPlus /> : <IconMinus />}
            {Math.abs(last.value)}
          </span>
          <RuleIcon icon={last.icon} />
          <span className="cc-points-board__rule">{rule}</span>
          {/* Both are in the page so the fit can measure each form before React draws it; CSS shows one. */}
          <span className="cc-points-board__who" data-who={names === count ? 'both' : 'names'} data-testid="points-board-who">
            {names}
          </span>
          {names === count ? null : (
            <span className="cc-points-board__who" data-who="count">
              {count}
            </span>
          )}
        </p>
      ) : (
        <p className="cc-points-board__none" aria-hidden="true">
          {t('classPoints.stripNone')}
        </p>
      )}
    </section>
  );
}
