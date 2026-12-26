/**
 * Simple "My achievements" (S47c, D-273): the earned achievements as a grid of big pictures with their
 * names and tier words; a tap opens what the achievement is for, the day and who gave it (one at a
 * time, `aria-expanded`). Then the two next achievements, closest first, each with its bar and "2 of 3",
 * dashed with a lock as in Full; "Show all" opens the rest. No level line (Full has it). The "seen"
 * reports and the celebration are the page's, as in Full (`useCelebrateNew`).
 * A lazy chunk (budget D-151): loaded only for a Simple page, preloaded after the first render.
 */
import { useState } from 'react';
import type { StudentAchievementsSection } from '../../../shared/contracts/achievements.ts';
import { pickText } from '../../../shared/i18n/index.ts';
import { BadgeArt } from '../../achievements/icons.tsx';
import { useI18n } from '../../lib/i18n.tsx';
import { whenText } from '../../modules/goals/shared.tsx';
import { Button } from '../../ui/Button.tsx';
import { IconLock } from '../../ui/icons.tsx';
import { EARNED_FIRST, TIER_KEY } from '../AchievementsSection.tsx';
import './simple.css';

/** Next achievements shown in Simple before "Show all". */
export const SIMPLE_LOCKED_FIRST = 2;

export function SimpleAchievements({ data, titleId }: { data: StudentAchievementsSection; titleId: string }) {
  const { t, locale } = useI18n();
  const [open, setOpen] = useState<string | null>(null);
  const [showEarned, setShowEarned] = useState(false);
  const [showAll, setShowAll] = useState(false);
  const ratio = (b: (typeof data.locked)[number]) => (b.progress ? b.progress.current / b.progress.target : 0);
  const locked = [...data.locked].sort((a, b) => ratio(b) - ratio(a));
  const next = showAll ? locked : locked.slice(0, SIMPLE_LOCKED_FIRST);
  const earned = showEarned ? data.earned : data.earned.filter((b, i) => i < EARNED_FIRST || b.isNew);
  return (
    <section className="cc-stack cc-simple" aria-labelledby={titleId} data-testid="student-achievements" data-layout="simple" data-cc-solid="">
      {data.earned.length === 0 ? (
        <p className="cc-card cc-student-empty__words cc-simple__calm" data-cc-solid="">{t('achievements.noneYet')}</p>
      ) : (
        <p className="cc-muted">{t('achievements.tapBadge')}</p>
      )}
      {earned.length ? (
        <ul className="cc-simple-badges">
          {earned.map((b) => {
            const shown = open === b.id;
            return (
              <li key={b.id}>
                <button type="button" className="cc-card cc-simple-badge" aria-expanded={shown} onClick={() => setOpen(shown ? null : b.id)} data-testid="student-badge" data-new={b.isNew || undefined} data-cc-solid="">
                  {b.isNew ? <span className="cc-chip cc-chip--success cc-simple-badge__new">{t('student.tile.new')}</span> : null}
                  <BadgeArt icon={b.icon} tier={b.tier} size={72} />
                  <strong>{pickText(b.name, locale)}</strong>
                  <span className="cc-muted">{t(TIER_KEY[b.tier])}</span>
                  {shown ? (
                    <span className="cc-stack cc-simple-badge__more">
                      <span>{pickText(b.description, locale)}</span>
                      <span className="cc-muted" data-testid="student-badge-date">
                        {t('achievements.earnedOn', { date: whenText(b.awardedAt, locale) })}
                      </span>
                      {b.by ? <span className="cc-muted">{t('achievements.givenBy', { name: b.by })}</span> : null}
                    </span>
                  ) : null}
                </button>
              </li>
            );
          })}
        </ul>
      ) : null}
      {data.earned.length > earned.length || showEarned ? (
        <Button className="cc-student-wide" onPress={() => setShowEarned((v) => !v)} aria-expanded={showEarned} data-testid="student-badges-earned-all">
          {showEarned ? t('achievements.showFewer') : t('achievements.showAllEarned', { count: data.earned.length })}
        </Button>
      ) : null}
      {locked.length ? (
        <>
          <h2 className="cc-h2">{t('achievements.almostThere')}</h2>
          <ul className="cc-badge-list">
            {next.map((b) => {
              const p = b.progress;
              const label = p ? t('achievements.progress', { current: p.current, target: p.target }) : null;
              return (
                <li key={b.id} className="cc-badge cc-badge--locked" data-testid="student-badge-locked">
                  <BadgeArt icon={b.icon} tier={b.tier} size={56} locked />
                  <span className="cc-stack cc-badge__text">
                    <strong>{pickText(b.name, locale)}</strong>
                    <span className="cc-muted cc-badge__tier">
                      <IconLock />
                      {t(TIER_KEY[b.tier])}
                    </span>
                    <span className="cc-muted">{pickText(b.description, locale)}</span>
                    {p && label ? (
                      <span className="cc-badge__progress">
                        <progress className="cc-progress" value={p.current} max={p.target} aria-label={`${pickText(b.name, locale)}: ${label}`} />
                        <span className="cc-badge__count">{label}</span>
                      </span>
                    ) : null}
                  </span>
                </li>
              );
            })}
          </ul>
          {locked.length > SIMPLE_LOCKED_FIRST ? (
            <Button className="cc-student-wide" onPress={() => setShowAll((v) => !v)} aria-expanded={showAll} data-testid="student-badges-all">
              {showAll ? t('achievements.showFewer') : t('achievements.showAll', { count: locked.length })}
            </Button>
          ) : null}
        </>
      ) : null}
    </section>
  );
}
