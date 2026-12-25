/**
 * The tour of the student page (D-359): three or four notes in very simple words, for both layouts, about
 * the parts that are on this child's home screen. A lazy chunk (the page's size budget, D-151): loaded on a
 * child's first visit and when a child asks for it in Help.
 */
import type { ReactNode } from 'react';
import { useI18n } from '../lib/i18n.tsx';
import { byStopOrder, type TourStop } from '../tour/stops.ts';
import { focusHome, Tour, TourOffer } from '../tour/Tour.tsx';

/** `goal` and `new-goal` are never on home together, so a child sees at most four. */
export const STUDENT_STOPS: readonly TourStop[] = byStopOrder([
  { key: 'goal', order: 10, title: 'student.goal.title', text: 'tour.student.goal' },
  { key: 'new-goal', order: 11, title: 'student.goal.title', text: 'tour.student.newGoal' },
  { key: 'tile', order: 20, title: 'student.home.tiles', text: 'tour.student.tiles' },
  { key: 'listen', order: 30, title: 'student.listen', text: 'tour.student.listen' },
  { key: 'help', order: 90, title: 'help.link', text: 'tour.student.help' },
]);

export interface StudentTourProps {
  running: boolean;
  homeId: string;
  /** Go on after this stop (the child used the page in mid-tour and came back home). */
  after: string | null;
  onStart: () => void;
  onStop: (key: string) => void;
  onEnd: () => void;
}

export default function StudentTour({ running, homeId, after, onStart, onStop, onEnd }: StudentTourProps): ReactNode {
  const { t } = useI18n();
  if (running) return <Tour stops={STUDENT_STOPS} homeId={homeId} after={after} onStop={onStop} onEnd={onEnd} />;
  return (
    <TourOffer
      text={t('tour.student.offer')}
      onShow={onStart}
      onLater={() => {
        onEnd();
        focusHome(homeId);
      }}
    />
  );
}
