/**
 * "My points" on the student page (S38d, D-221, D-222, D-223): the child's own total, the character and a
 * choice among the pictures they may have (the starting set and what they earned), the ladder with what is next,
 * and the privileges as an owed / planned / done list. Positive things only (D-220): no minus history, no other
 * child, no rank, no reason a teacher gave. Choosing saves at once (the picture the child taps is theirs) and
 * says so in words. Celebrations are `PointsCelebration.ts`. A lazy chunk of the student page (budget D-151).
 */
import { useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { studentCharacterImage, studentChooseCharacter, type StudentCharacter, type StudentClassPointsSection, type StudentLadderStep } from '../../shared/contracts/classPointsStudent.ts';
import { formatDay, pickText } from '../../shared/i18n/index.ts';
import { call, urlFor } from '../lib/api.ts';
import { useI18n } from '../lib/i18n.tsx';
import { Button } from '../ui/Button.tsx';
import { IconCheck, IconFlag, IconImage, IconLock, IconStar, IconTrophy } from '../ui/icons.tsx';
import { STUDENT_PAGE_KEY } from './keys.ts';

/** A picture of a character; a picture that cannot be loaded leaves no broken frame. */
function Picture({ contextId, id, size }: { contextId: string; id: string; size: 'sm' | 'lg' }) {
  const [broken, setBroken] = useState(false);
  if (broken)
    return (
      <span className={`cc-points-art cc-points-art--${size} cc-points-art--none`} aria-hidden="true">
        <IconImage />
      </span>
    );
  return <img className={`cc-points-art cc-points-art--${size}`} src={urlFor(studentCharacterImage, { contextId, pictureId: id })} alt="" onError={() => setBroken(true)} />;
}

export function ClassPointsSection({ data, titleId }: { data: StudentClassPointsSection; titleId: string }) {
  const { t, locale } = useI18n();
  const qc = useQueryClient();
  const [notice, setNotice] = useState<{ kind: 'saved' | 'failed'; name: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const [picked, setPicked] = useState<StudentCharacter | null>(null);
  const mine = picked ?? data.character;
  const next = data.steps.find((s) => s.state === 'next') ?? null;
  const lastReached = [...data.steps].filter((s) => s.state === 'reached').pop();
  const from = lastReached?.threshold ?? 0;
  const rewardName = (s: StudentLadderStep) => (s.kind === 'character' ? t('studentPoints.newCharacters') : pickText(s.label, locale));
  const choose = async (c: StudentCharacter) => {
    if (busy || c.id === mine?.id) return;
    setBusy(true);
    setNotice(null);
    try {
      await call(studentChooseCharacter, { contextId: data.contextId, pictureId: c.id });
      setPicked(c);
      setNotice({ kind: 'saved', name: pickText(c.name, locale) });
      void qc.invalidateQueries({ queryKey: STUDENT_PAGE_KEY });
    } catch {
      setNotice({ kind: 'failed', name: '' });
    } finally {
      setBusy(false);
    }
  };
  return (
    <section className="cc-stack cc-points" aria-labelledby={titleId} data-testid="student-points">
      <div className="cc-card cc-row cc-points__me">
        {mine ? (
          <Picture contextId={data.contextId} id={mine.id} size="lg" />
        ) : (
          <span className="cc-points-art cc-points-art--lg cc-points-art--none" aria-hidden="true">
            <IconImage />
          </span>
        )}
        <div className="cc-stack cc-points__total">
          <p className="cc-points__big" data-testid="student-points-total">
            <IconStar />
            <strong>{t('studentPoints.total', { count: data.total })}</strong>
          </p>
          <p>{mine ? `${t('studentPoints.myCharacter')}: ${pickText(mine.name, locale)}` : t('studentPoints.noCharacter')}</p>
          {next ? (
            <>
              <p data-testid="student-points-next">{t('studentPoints.toNext', { count: next.threshold - data.total, reward: rewardName(next) })}</p>
              <progress
                className="cc-progress"
                value={Math.max(0, data.total - from)}
                max={Math.max(1, next.threshold - from)}
                aria-label={t('studentPoints.progress', { current: Math.max(0, data.total - from), target: Math.max(1, next.threshold - from) })}
              />
            </>
          ) : data.steps.length ? (
            <p className="cc-muted">{t('studentPoints.allReached')}</p>
          ) : (
            <p className="cc-muted">{t('studentPoints.noSteps')}</p>
          )}
        </div>
      </div>

      <h2 className="cc-h2">{t('studentPoints.chooseTitle')}</h2>
      {data.options.length === 0 ? <p className="cc-muted">{t('studentPoints.chooseNone')}</p> : null}
      {data.options.length && data.canChoose ? <p className="cc-muted">{t('studentPoints.chooseHint')}</p> : null}
      {!data.canChoose ? <p className="cc-muted">{t('studentPoints.readOnly')}</p> : null}
      {data.options.length && data.canChoose ? (
        <ul className="cc-points__choices" data-testid="student-points-options">
          {data.options.map((c) => (
            <li key={c.id}>
              <Button variant={mine?.id === c.id ? 'primary' : 'secondary'} aria-pressed={mine?.id === c.id} isDisabled={busy} onPress={() => void choose(c)} data-testid="student-points-option">
                <Picture contextId={data.contextId} id={c.id} size="sm" />
                <span>{pickText(c.name, locale)}</span>
                {mine?.id === c.id ? (
                  <span className="cc-points__mine">
                    <IconCheck />
                    {t('studentPoints.chosen')}
                  </span>
                ) : null}
              </Button>
            </li>
          ))}
        </ul>
      ) : null}
      <p role="status" className="cc-points__status" data-testid="student-points-status">
        {notice?.kind === 'saved' ? t('studentPoints.saved', { name: notice.name }) : notice?.kind === 'failed' ? t('studentPoints.choiceFailed') : ''}
      </p>

      {data.steps.length ? (
        <>
          <h2 className="cc-h2">{t('studentPoints.rewardsTitle')}</h2>
          <ol className="cc-points__ladder" data-testid="student-points-ladder">
            {data.steps.map((s) => (
              <li key={`${s.threshold}-${s.kind}`} className="cc-points__rung" data-state={s.state}>
                <strong className="cc-points__at">{t('studentPoints.atPoints', { count: s.threshold })}</strong>
                <span className="cc-points__what">
                  {s.kind === 'character' ? <IconImage /> : <IconTrophy />}
                  <span>{rewardName(s)}</span>
                </span>
                <span className="cc-chip cc-points__state">
                  {s.state === 'reached' ? <IconCheck /> : s.state === 'next' ? <IconFlag /> : <IconLock />}
                  {t(s.state === 'reached' ? 'studentPoints.stateReached' : s.state === 'next' ? 'studentPoints.stateNext' : 'studentPoints.stateLater')}
                </span>
              </li>
            ))}
          </ol>
        </>
      ) : null}

      <h2 className="cc-h2">{t('studentPoints.privilegesTitle')}</h2>
      {data.privileges.length ? (
        <ul className="cc-points__privs" data-testid="student-points-privileges">
          {data.privileges.map((p, i) => (
            <li key={`${p.threshold}-${i}`} className="cc-card cc-row cc-points__priv" data-state={p.state}>
              {p.state === 'done' ? <IconCheck /> : <IconTrophy />}
              <span className="cc-stack">
                <strong>{pickText(p.label, locale)}</strong>
                <span className="cc-muted">
                  {p.state === 'owed'
                    ? t('studentPoints.privOwed')
                    : p.state === 'planned' && p.plannedDate
                      ? t('studentPoints.privPlanned', { day: formatDay(p.plannedDate, locale) })
                      : p.doneDate
                        ? t('studentPoints.privDoneOn', { day: formatDay(p.doneDate, locale) })
                        : t('studentPoints.privDone')}
                </span>
              </span>
            </li>
          ))}
        </ul>
      ) : (
        <p className="cc-muted">{t('studentPoints.privilegesNone')}</p>
      )}
    </section>
  );
}
