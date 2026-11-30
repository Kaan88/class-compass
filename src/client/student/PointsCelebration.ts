/**
 * New things are celebrated when the student page opens, on any screen, once per visit (D-122, S38d): new
 * badges and new Class Points rewards share ONE `celebrate()` call, with one combined message when there are
 * both ("2 new achievements and 1 new reward!"), because a second `celebrate()` would restart the overlay and
 * its sounds. Then the page tells the server what was seen: award rows (`AchievementsSection.tsx`) and
 * reached rows (here). The reward row ids celebrated go in a module-level set (a visit is one page load).
 * A quiet reward (`quiet`: no give reached it) is reported as seen but never celebrated. A failed "seen"
 * report is not retried for rewards: the reward is celebrated once more on the next visit, which is better
 * than never. Never a minus point: the page holds none.
 */
import { useEffect } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { classLocales, type ClassLanguage } from '../../shared/classLanguage.ts';
import type { StudentAchievementsSection } from '../../shared/contracts/achievements.ts';
import { STUDENT_SEEN_MAX, studentSeenRewards, type StudentClassPointsSection } from '../../shared/contracts/classPointsStudent.ts';
import { pickText } from '../../shared/i18n/index.ts';
import { call } from '../lib/api.ts';
import { useI18n } from '../lib/i18n.tsx';
import { celebrate } from '../themes/Celebration.tsx';
import { claimBadges, freshBadges } from './AchievementsSection.tsx';
import { STUDENT_PAGE_KEY } from './keys.ts';

const celebrated = new Set<string>();

/** Tests only: forget this "visit". */
export const resetPointsCelebrationForTests = () => celebrated.clear();

export function useCelebrateNew(
  badges: ReadonlyArray<{ subjectId: string; data: StudentAchievementsSection }>,
  points: ReadonlyArray<{ data: StudentClassPointsSection }>,
  language: ClassLanguage | null,
) {
  const { t, locale } = useI18n();
  const qc = useQueryClient();
  const newBadges = freshBadges(badges);
  const newRewards = points.flatMap(({ data }) => data.fresh.filter((r) => !celebrated.has(r.reachedId)));
  // The message is a fixed string: wait for a language the class has switched on (the first render still shows the device's saved one).
  const ready = language !== null && classLocales(language).includes(locale);
  useEffect(() => {
    if (!ready || (!newBadges.length && !newRewards.length)) return;
    for (const r of newRewards) celebrated.add(r.reachedId);
    const loud = newRewards.filter((r) => !r.quiet);
    const topReward = [...loud].sort((a, b) => b.threshold - a.threshold)[0];
    const firstBadge = newBadges[0];
    if (firstBadge && topReward) {
      celebrate(t('studentPoints.celebrate.both', { badges: t('studentPoints.celebrate.badgesPart', { count: newBadges.length }), rewards: t('studentPoints.celebrate.rewardsPart', { count: loud.length }) }));
    } else if (firstBadge) {
      celebrate(newBadges.length === 1 ? t('achievements.newBadge', { name: pickText(firstBadge.name, locale) }) : t('achievements.newBadges', { count: newBadges.length }));
    } else if (topReward) {
      celebrate(
        loud.length > 1
          ? t('studentPoints.celebrate.many', { count: loud.length })
          : topReward.kind === 'character'
            ? t('studentPoints.celebrate.character', { count: topReward.threshold })
            : t('studentPoints.celebrate.privilege', { count: topReward.threshold, reward: pickText(topReward.label, locale) }),
      );
    }
    if (newBadges.length) claimBadges(newBadges, () => void qc.invalidateQueries({ queryKey: STUDENT_PAGE_KEY }));
    const ids = newRewards.map((r) => r.reachedId);
    if (!ids.length) return;
    void (async () => {
      try {
        for (let i = 0; i < ids.length; i += STUDENT_SEEN_MAX) await call(studentSeenRewards, { reachedIds: ids.slice(i, i + STUDENT_SEEN_MAX) });
        await qc.invalidateQueries({ queryKey: STUDENT_PAGE_KEY });
      } catch {
        /* celebrated again on the next visit */
      }
    })();
  }, [newBadges, newRewards, ready, t, locale, qc]);
}
