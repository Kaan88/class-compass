/**
 * The step celebration on the classroom board (S38b, D-221, D-224): a child reached a reward step. The
 * board plays the existing fanfare and full-screen celebration (`celebrate()`, which obeys the class's
 * animation and sound switches and reduced motion) and shows a card: the child, the points reached and, for
 * a privilege, its words and "Added to the list". Several in one tap come one after another. Mounted once
 * with every board (`boardWatchers`), so a step reached from the teacher's phone is celebrated on the
 * classroom screen too (the queue is in `stepCelebrations.ts`). Minus points never reach a step, so nothing
 * here ever sounds or moves for one.
 *
 * S38c adds the character part: for a character step the card offers "Choose now" / "Later" where the
 * `data-kind="character"` branch below says so.
 */
import { useEffect } from 'react';
import { pickText } from '../../../shared/i18n/index.ts';
import { useI18n } from '../../lib/i18n.tsx';
import { celebrate } from '../../themes/Celebration.tsx';
import { Button } from '../../ui/Button.tsx';
import { DialogActions, Modal } from '../../ui/Dialog.tsx';
import { IconImage, IconTrophy } from '../../ui/icons.tsx';
import { Avatar } from '../../ui/Students.tsx';
import { receivedAtOf, useLessonRoster, useLessonState } from '../lessons/lessonClient.ts';
import type { BoardWatcherProps } from '../types.ts';
import { acceptPolledCues, useCelebration } from './stepCelebrations.ts';

export function StepCelebrationWatcher({ context }: BoardWatcherProps) {
  const { t, locale } = useI18n();
  const lessonQuery = useLessonState(context.id);
  const state = lessonQuery.data?.data.classPoints ?? null;
  const lessonId = lessonQuery.data?.data.lesson?.id ?? null;
  const roster = useLessonRoster(context.id, lessonId).data?.students ?? [];
  const { item, done } = useCelebration(context.id);

  // Steps other devices' gives reached (D-224): queued when fresh, otherwise only marked as played.
  useEffect(() => {
    if (state?.reached.length) acceptPolledCues(context.id, state.reached, receivedAtOf.get(state) ?? Date.now());
  }, [context.id, state]);

  const student = item ? roster.find((s) => s.id === item.studentId) : undefined;
  const name = student?.fullName ?? '';
  const headline = item ? t('classPoints.cele.reached', { name, count: item.threshold }) : '';
  // The fanfare and the full-screen show start when the card does (never on load: only a step reached by a give is queued).
  useEffect(() => {
    if (item) celebrate(headline);
  }, [item?.key]); // one celebration per queued step (the headline follows the same key)

  if (!item) return null;
  return (
    <Modal isOpen onOpenChange={(open) => (open ? null : done())} title={t('classPoints.cele.title')} testId="step-celebration">
      <div className="cc-stack cc-step-cele" data-kind={item.kind} data-testid="step-celebration-card">
        {student ? <Avatar name={student.fullName} id={student.id} hue={student.avatarHue} initials={student.initials} size="lg" /> : null}
        <p className="cc-step-cele__big" data-testid="step-celebration-text">
          {headline}
        </p>
        {item.kind === 'privilege' ? (
          <>
            <p className="cc-step-cele__reward">
              <IconTrophy />
              <span>{pickText(item.label, locale)}</span>
            </p>
            <p className="cc-muted">{t('classPoints.cele.addedToList')}</p>
          </>
        ) : (
          <p className="cc-step-cele__reward">
            <IconImage />
            <span>{t('classPoints.cele.character')}</span>
          </p>
        )}
      </div>
      <DialogActions>
        <Button variant="primary" onPress={done} autoFocus data-testid="step-celebration-ok">
          {t('classPoints.cele.ok')}
        </Button>
      </DialogActions>
    </Modal>
  );
}
