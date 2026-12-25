/**
 * The tour in the teacher and administration areas (D-359): the offer on the home page of a new account, the
 * tour itself, and "Show the tour" in Help.
 *
 * It is never on a screen the class may be looking at: not in classroom mode (locked or not) and not while
 * a lesson of this teacher is running (until the server has said that none is, nothing shows). It lives
 * inside the PIN gate, on one page: the lock, signing out and any navigation unmount it.
 */
import { useEffect, useState } from 'react';
import { useNavigate } from '@tanstack/react-router';
import { useQueryClient } from '@tanstack/react-query';
import { answerTour, type TOUR_ANSWERS } from '../../shared/contracts/auth.ts';
import { call } from '../lib/api.ts';
import { useI18n } from '../lib/i18n.tsx';
import { ME_KEY, type Me } from '../lib/session.ts';
import { useActiveLessons } from '../modules/lessons/lessonClient.ts';
import { Button } from '../ui/Button.tsx';
import type { TourStop } from './stops.ts';
import { focusHome, Tour, TourOffer } from './Tour.tsx';

/** Set by Help's button and used up by the next home page that mounts. */
let requested = false;
export function requestTour() {
  requested = true;
}

/** Whether a lesson of this teacher is running: null until the server has answered. An administrator has none. */
function useLessonRunning(me: Me, enabled: boolean): boolean | null {
  const q = useActiveLessons(enabled && me.role === 'teacher');
  if (me.role !== 'teacher') return false;
  return q.data ? q.data.lessons.length > 0 : null;
}

export function StaffTour({ me, stops, homeId, hold = false }: { me: Me; stops: readonly TourStop[]; homeId: string; hold?: boolean }) {
  const { t } = useI18n();
  const qc = useQueryClient();
  const [wanted, setWanted] = useState(() => requested);
  const [answered, setAnswered] = useState(false);
  const open = me.tourOffer === true && !answered;
  const running = useLessonRunning(me, (wanted || open) && !me.classroomMode);
  const allowed = !hold && !me.classroomMode && running === false;
  useEffect(() => {
    requested = false;
  }, []);
  // The class is watching, or a lesson has started: a tour that waited or ran is over, not paused.
  const blocked = hold || me.classroomMode || running === true;
  useEffect(() => {
    if (blocked) setWanted(false);
  }, [blocked]);

  const answer = (a: (typeof TOUR_ANSWERS)[number]) => {
    setAnswered(true);
    call(answerTour, { answer: a }).then(
      () =>
        qc.setQueryData<Me | null>(ME_KEY, (m) => {
          if (!m) return m;
          const { tourOffer: _answered, ...rest } = m;
          return rest;
        }),
      // Not saved (no connection): the offer comes back on the next visit, which is all that is lost.
      () => undefined,
    );
  };

  if (!allowed) return null;
  if (wanted)
    return (
      <Tour
        stops={stops}
        homeId={homeId}
        onEnd={() => {
          setWanted(false);
          // Started from Help while the offer was still open: that is an answer too.
          if (open) answer('taken');
        }}
      />
    );
  if (!open) return null;
  return (
    <TourOffer
      text={t('tour.offer')}
      onShow={() => {
        answer('taken');
        setWanted(true);
      }}
      onLater={() => {
        answer('declined');
        focusHome(homeId);
      }}
    />
  );
}

/** Help → "Show the tour", or one line saying why it cannot be shown now. */
export function HelpTour({ me }: { me: Me }) {
  const { t } = useI18n();
  const navigate = useNavigate();
  const running = useLessonRunning(me, !me.classroomMode);
  if (me.classroomMode || running)
    return (
      <p className="cc-muted cc-help__tour" data-testid="help-tour-off">
        {t(me.classroomMode ? 'tour.offInClassroomMode' : 'tour.offInLesson')}
      </p>
    );
  if (running === null) return null;
  return (
    <div className="cc-row cc-help__tour">
      <Button
        onPress={() => {
          requestTour();
          void navigate({ to: me.role === 'admin' ? '/admin' : '/teacher' });
        }}
        data-testid="help-tour"
      >
        {t('tour.showAgain')}
      </Button>
      <span className="cc-muted">{t('tour.showAgainHint')}</span>
    </div>
  );
}
