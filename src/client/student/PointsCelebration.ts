/**
 * New Class Points rewards are celebrated when the student page opens, on any screen, once per visit (S38d,
 * D-221; the same shape as the badge celebration, D-122): the row ids celebrated go in a module-level set (a visit
 * is one page load), then the page tells the server they were seen. `celebrate()` obeys the class's animation and
 * sound switches and reduced motion. Never for a minus point: the page holds none. A failed "seen" report is not
 * retried: the reward is celebrated once more on the next visit, which is better than never.
 */
import { useEffect } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { classLocales, type ClassLanguage } from '../../shared/classLanguage.ts';
import { STUDENT_SEEN_MAX, studentSeenRewards, type StudentClassPointsSection } from '../../shared/contracts/classPointsStudent.ts';
import { pickText } from '../../shared/i18n/index.ts';
import { call } from '../lib/api.ts';
import { useI18n } from '../lib/i18n.tsx';
import { celebrate } from '../themes/Celebration.tsx';
import { STUDENT_PAGE_KEY } from './keys.ts';

const celebrated = new Set<string>();

/** Tests only: forget this "visit". */
export const resetPointsCelebrationForTests = () => celebrated.clear();

export function useCelebrateNewRewards(items: ReadonlyArray<{ data: StudentClassPointsSection }>, language: ClassLanguage | null) {
  const { t, locale } = useI18n();
  const qc = useQueryClient();
  const fresh = items.flatMap(({ data }) => data.fresh.filter((r) => !celebrated.has(r.reachedId)));
  // The message is a fixed string: wait for a language the class has switched on (see the badge celebration).
  const ready = language !== null && classLocales(language).includes(locale);
  useEffect(() => {
    if (!fresh.length || !ready) return;
    for (const r of fresh) celebrated.add(r.reachedId);
    // A quiet reward (no give reached it) is marked seen below but never celebrated.
    const loud = fresh.filter((r) => !r.quiet);
    const top = [...loud].sort((a, b) => b.threshold - a.threshold)[0];
    if (top)
      celebrate(
        loud.length > 1
          ? t('studentPoints.celebrate.many', { count: loud.length })
          : top.kind === 'character'
            ? t('studentPoints.celebrate.character', { count: top.threshold })
            : t('studentPoints.celebrate.privilege', { count: top.threshold, reward: pickText(top.label, locale) }),
      );
    const ids = fresh.map((r) => r.reachedId);
    void (async () => {
      try {
        for (let i = 0; i < ids.length; i += STUDENT_SEEN_MAX) await call(studentSeenRewards, { reachedIds: ids.slice(i, i + STUDENT_SEEN_MAX) });
        await qc.invalidateQueries({ queryKey: STUDENT_PAGE_KEY });
      } catch {
        /* celebrated again on the next visit */
      }
    })();
  }, [fresh, ready, t, locale, qc]);
}
