/**
 * The tour in the teacher and administration areas (D-359): the offer on the home page of a new account, the
 * tour itself, and "Show the tour" in Help.
 *
 * It is never on a screen the class may be looking at: not in classroom mode (locked or not) and not while
 * a lesson of this teacher is running (until the server has said that none is, nothing shows). It lives
 * inside the PIN gate, on one page. Using a control of the page only pauses it: back on this page it goes on
 * at the next stop. The pause is kept in memory only, as a sensitive query: the lock, classroom mode and
 * signing out drop it with everything else of the teacher area, and a reload forgets it.
 */
import { useEffect, useRef, useState } from 'react';
import { useNavigate } from '@tanstack/react-router';
import { useQueryClient, type QueryClient } from '@tanstack/react-query';
import { answerTour, type TOUR_ANSWERS } from '../../shared/contracts/auth.ts';
import { call } from '../lib/api.ts';
import { useI18n } from '../lib/i18n.tsx';
import { SENSITIVE } from '../lib/queryClient.ts';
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

/** The stop a tour was at when its page was left, and whose tour it is. */
interface Paused {
  user: string;
  at: string;
}
export const TOUR_PAUSED_KEY = [SENSITIVE, 'tourPaused'] as const;
const pausedAt = (qc: QueryClient, me: Me) => {
  const p = qc.getQueryData<Paused>(TOUR_PAUSED_KEY);
  return p?.user === me.id ? p.at : null;
};
function keepPlace(qc: QueryClient, me: Me, at: string) {
  // Nobody observes it, so without this the cache would forget it after a few minutes on another page.
  qc.setQueryDefaults(TOUR_PAUSED_KEY, { gcTime: Infinity });
  qc.setQueryData<Paused>(TOUR_PAUSED_KEY, { user: me.id, at });
}
const forgetPlace = (qc: QueryClient) => qc.removeQueries({ queryKey: TOUR_PAUSED_KEY });

/** Whether a lesson of this teacher is running: null until the server has answered. An administrator has none. */
function useLessonRunning(me: Me, enabled: boolean): { running: boolean | null; failed: boolean; asking: boolean; ask: () => void } {
  const q = useActiveLessons(enabled && me.role === 'teacher');
  const running = me.role !== 'teacher' ? false : q.data ? q.data.lessons.length > 0 : null;
  return { running, failed: running === null && q.isError, asking: q.isFetching, ask: () => void q.refetch() };
}

export function StaffTour({ me, stops, homeId, hold = false }: { me: Me; stops: readonly TourStop[]; homeId: string; hold?: boolean }) {
  const { t } = useI18n();
  const qc = useQueryClient();
  // From Help: from the first stop. After a pause: from the stop after the one that was used.
  const [wanted, setWanted] = useState<{ after: string | null } | null>(() => {
    if (requested) return { after: null };
    const after = pausedAt(qc, me);
    return after === null ? null : { after };
  });
  const [answered, setAnswered] = useState(false);
  const open = me.tourOffer === true && !answered;
  const { running, failed } = useLessonRunning(me, (wanted !== null || open) && !me.classroomMode);
  const allowed = !hold && !me.classroomMode && running === false;
  useEffect(() => {
    requested = false;
  }, []);
  // The class is watching, or a lesson has started: a tour that waited or ran is over, not paused.
  const blocked = hold || me.classroomMode || running === true;
  useEffect(() => {
    if (!blocked) return;
    setWanted(null);
    forgetPlace(qc);
  }, [blocked, qc]);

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

  // A tour that starts is the answer, also from Help and however it ends. (If the first try was not saved, a
  // tour that goes on after a pause says it again.)
  const answerRef = useRef(answer);
  answerRef.current = answer;
  const sent = useRef(false);
  const starts = allowed && wanted !== null && open;
  useEffect(() => {
    if (!starts || sent.current) return;
    sent.current = true;
    answerRef.current('taken');
  }, [starts]);

  if (allowed && wanted)
    return (
      <Tour
        stops={stops}
        homeId={homeId}
        after={wanted.after}
        onStop={(at) => keepPlace(qc, me, at)}
        onEnd={() => {
          forgetPlace(qc);
          setWanted(null);
        }}
      />
    );
  // The place of the offer is kept while the server is asked about a lesson, so that nothing jumps under a finger.
  const waiting = !hold && !me.classroomMode && running === null && !failed;
  if (!open || wanted || !(allowed || waiting)) return null;
  return (
    <TourOffer
      waiting={waiting}
      text={t('tour.offer')}
      onShow={() => setWanted({ after: null })}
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
  const { running, failed, asking, ask } = useLessonRunning(me, !me.classroomMode);
  if (me.classroomMode || running)
    return (
      <p className="cc-muted cc-help__tour" data-testid="help-tour-off">
        {t(me.classroomMode ? 'tour.offInClassroomMode' : 'tour.offInLesson')}
      </p>
    );
  if (failed)
    return (
      <div className="cc-row cc-help__tour" data-testid="help-tour-failed">
        <span className="cc-muted" role="status">
          {t('tour.failed')}
        </span>
        <Button onPress={ask} isDisabled={asking}>
          {t('tour.tryAgain')}
        </Button>
      </div>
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
