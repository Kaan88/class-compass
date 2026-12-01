/**
 * "Step 2 of 3" above a step's question, with a bar per step (S47, the student page): the words say
 * where the child is, the bars show it at a glance (decorative, so a screen reader reads the words once).
 */
import { useI18n } from '../lib/i18n.tsx';

export function StepCount({ step, total }: { step: number; total: number }) {
  const { t } = useI18n();
  return (
    <p className="cc-student__step">
      <span>{t('student.step', { n: step, total })}</span>
      {total > 1 ? (
        <span className="cc-student__step-bars" aria-hidden="true">
          {Array.from({ length: total }, (_, i) => (
            <i key={i} data-on={i < step || undefined} />
          ))}
        </span>
      ) : null}
    </p>
  );
}
