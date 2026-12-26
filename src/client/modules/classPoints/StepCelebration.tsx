/**
 * The step celebration on the classroom board (S38b, D-221, D-224): children reached a reward step. The board
 * plays the existing fanfare and full-screen celebration ONCE for a give (`celebrate()`, which obeys the class's
 * animation and sound switches and reduced motion; this card has no animation of its own) and shows ONE card
 * for the whole give: for each step reached the names of the children, the points reached and, for a
 * privilege, its words and "Added to the list". Mounted once with every board (`boardWatchers`), so a step
 * reached from the teacher's phone is celebrated on the classroom screen too (the queue is in
 * `stepCelebrations.ts`). On a screen that did not make the give the card closes by itself a few seconds after
 * the celebration ends (nobody is standing at it); the giving screen's card waits for OK. Minus points never
 * reach a step, so nothing here ever sounds or moves for one.
 *
 * Character steps offer "Choose now" on every board, the celebrating one too (the child may walk up to the board;
 * D-223 second review), inside the same dialog. An untouched card another device brought still closes by itself;
 * the timer stops for good once someone starts choosing.
 */
import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { pickText } from '../../../shared/i18n/index.ts';
import { useI18n } from '../../lib/i18n.tsx';
import { CELEBRATION_MS, celebrate } from '../../themes/Celebration.tsx';
import { Button } from '../../ui/Button.tsx';
import { DialogActions, Modal } from '../../ui/Dialog.tsx';
import { IconImage, IconTrophy } from '../../ui/icons.tsx';
import { Avatar } from '../../ui/Students.tsx';
import { useLessonRoster, useLessonState } from '../lessons/lessonClient.ts';
import type { BoardWatcherProps } from '../types.ts';
import { CharacterChooser } from './CharacterChooser.tsx';
import { acceptPolledCues, claimFanfare, dropContext, markDisplayed, reconcileWaiting, useCelebration, type CelebrationItem } from './stepCelebrations.ts';

/** A card another device's give brought closes this long after the celebration itself ends. */
export const AUTO_CLOSE_EXTRA_MS = 4000;

/** The steps of one give in the order of the points reached, each with its children. */
function byStep(items: readonly CelebrationItem[]) {
  const groups = new Map<string, { first: CelebrationItem; studentIds: string[] }>();
  for (const i of [...items].sort((a, b) => a.threshold - b.threshold)) {
    const g = groups.get(i.stepId) ?? { first: i, studentIds: [] };
    g.studentIds.push(i.studentId);
    groups.set(i.stepId, g);
  }
  return [...groups.values()];
}

export function StepCelebrationWatcher({ context }: BoardWatcherProps) {
  const { t, locale } = useI18n();
  const lessonQuery = useLessonState(context.id);
  const state = lessonQuery.data?.data.classPoints ?? null;
  const lessonId = lessonQuery.data?.data.lesson?.id ?? null;
  const rosterData = useLessonRoster(context.id, lessonId).data;
  const roster = rosterData?.students ?? [];
  const { items: queued, done } = useCelebration(context.id, lessonId);
  // Nothing is shown for a class+subject whose Class Points are off (no state) or whose lesson is not running. The card and
  // the fanfare's words name the children, so they wait for the roster (a board that has only just opened; FR3): a
  // celebration never says "reached 10 points" without saying who.
  const items = state && rosterData ? queued : [];
  const [choice, setChoice] = useState<{ batchId: string; contextId: string; studentId: string } | null>(null);
  const [touched, setTouched] = useState<string | null>(null); // the give whose card someone started to use: it no longer closes by itself
  const [completed, setCompleted] = useState<{ batchId: string; contextId: string; students: string[] } | null>(null);
  const card = useRef<HTMLDivElement>(null);
  const [returnFocus, setReturnFocus] = useState(false);

  const nameOf = (id: string) => roster.find((s) => s.id === id)?.fullName ?? '';
  const list = new Intl.ListFormat(locale, { style: 'long', type: 'conjunction' });
  const sections = byStep(items).map((g) => ({
    ...g,
    headline: t('classPoints.cele.reached', { name: list.format(g.studentIds.map(nameOf).filter(Boolean)), count: g.first.threshold }),
  }));
  const batchId = items[0]?.batchId ?? null;
  // Which card is really on screen: reconciliation leaves that one alone, never merely the head of the queue.
  useEffect(() => {
    if (!batchId) return;
    markDisplayed(context.id, batchId);
    return () => markDisplayed(context.id, null);
  }, [context.id, batchId]);
  // Steps other devices' gives reached (D-224): queued when fresh (counted from when the request for this answer left), otherwise only
  // marked as played; a waiting card whose give the server no longer lists (Undo, a void) or of another lesson goes. A copy of the
  // lesson state from an older version (no `reached`) reads as none.
  useEffect(() => {
    if (!state || !lessonId) {
      // The module was switched off (or the lesson is gone): nothing waiting for this class+subject stays renderable.
      dropContext(context.id);
      return;
    }
    const reached = state.reached ?? [];
    if (reached.length) acceptPolledCues(context.id, lessonId, reached);
    reconcileWaiting(context.id, lessonId, new Set(reached.map((c) => c.key)));
  }, [context.id, lessonId, state]);
  const headline = sections[0]?.headline ?? null;
  const auto = items.length > 0 && items.every((i) => i.auto);
  const selected = lessonId && choice?.batchId === batchId && choice.contextId === context.id ? choice.studentId : null;
  useLayoutEffect(() => {
    if (!selected && returnFocus) card.current?.focus();
  }, [selected, returnFocus]);

  // One fanfare and full-screen show per give, when its card appears (never on load: only a step reached by a give is queued). The
  // claim is the tab's, not this component's: a board left and reopened before the card is dismissed shows it without the fanfare.
  useEffect(() => {
    if (batchId && claimFanfare(context.id, batchId)) celebrate(headline, { cause: batchId });
  }, [batchId]); // once per give: the headline is only its words

  // A screen nobody gave on closes the card by itself, after the celebration has had its time.
  useEffect(() => {
    if (!batchId || !auto || touched === batchId) return;
    const h = setTimeout(done, CELEBRATION_MS + AUTO_CLOSE_EXTRA_MS);
    return () => clearTimeout(h);
  }, [batchId, auto, touched]); // the timer belongs to the give; starting to choose stops it

  if (!items.length) return null;
  const children = [...new Set(items.map((i) => i.studentId))].map((id) => roster.find((s) => s.id === id)).filter((s) => s !== undefined);
  const hasPictures = (i: CelebrationItem) => state?.steps?.find((s) => s.id === i.stepId)?.hasPictures ?? i.hasPictures ?? false;
  const eligible = new Set(items.filter((i) => i.kind === 'character' && hasPictures(i) && nameOf(i.studentId)).map((i) => i.studentId));
  const chosen = completed?.batchId === batchId && completed.contextId === context.id ? completed.students : [];
  const canChoose = lessonId !== null && eligible.size > 0;
  const later = canChoose && [...eligible].some((id) => !chosen.includes(id));
  const seen = new Set<string>();
  const actions = (g: (typeof sections)[number]) => {
    if (!canChoose || !hasPictures(g.first)) return null;
    const ids = g.studentIds.filter((id) => {
      if (!eligible.has(id) || seen.has(id)) return false;
      seen.add(id);
      return true;
    });
    return ids.length ? (
      <div className="cc-row cc-wrap">
        {ids.map((id) => chosen.includes(id) ? (
          <span className="cc-chip" key={id}>{t('classPoints.cele.chosenNamed', { name: nameOf(id) })}</span>
        ) : (
          <Button key={id} variant="primary" onPress={() => {
            setReturnFocus(false);
            setTouched(g.first.batchId);
            setChoice({ batchId: g.first.batchId, contextId: context.id, studentId: id });
          }}>
            {eligible.size === 1 ? t('classPoints.cele.chooseNow') : t('classPoints.cele.chooseNowNamed', { name: nameOf(id) })}
          </Button>
        ))}
      </div>
    ) : null;
  };
  const close = () => { setChoice(null); setCompleted(null); setReturnFocus(false); done(); };
  const backToCard = () => {
    setReturnFocus(true);
    setChoice(null);
  };
  const content = (
    <>
      <div className="cc-stack cc-step-cele" data-testid="step-celebration-card" tabIndex={-1} ref={card}>
        <div className="cc-row cc-step-cele__faces">
          {children.slice(0, 8).map((s) => (
            <Avatar key={s.id} name={s.fullName} id={s.id} hue={s.avatarHue} initials={s.initials} size="lg" />
          ))}
        </div>
        {sections.map((g) => (
          <section key={g.first.stepId} className="cc-stack cc-step-cele__step" data-kind={g.first.kind} data-testid="step-celebration-step">
            <p className="cc-step-cele__big" data-testid="step-celebration-text">
              {g.headline}
            </p>
            {g.first.kind === 'privilege' ? (
              <>
                <p className="cc-step-cele__reward">
                  <IconTrophy />
                  <span>{pickText(g.first.label, locale)}</span>
                </p>
                <p className="cc-muted">{t('classPoints.cele.addedToList')}</p>
              </>
            ) : (
              <>
                <p className="cc-step-cele__reward">
                  <IconImage />
                  <span>{t('classPoints.cele.character')}</span>
                </p>
                {actions(g)}
              </>
            )}
          </section>
        ))}
      </div>
      <DialogActions>
        <Button variant={later ? 'secondary' : 'primary'} onPress={close} autoFocus={!returnFocus} data-testid="step-celebration-ok">
          {t(later ? 'classPoints.cele.later' : 'classPoints.cele.ok')}
        </Button>
      </DialogActions>
    </>
  );
  return (
    <Modal isOpen onOpenChange={(open) => (open ? null : close())} title={selected ? t('classPoints.cele.chooseFor', { name: nameOf(selected) }) : t('classPoints.cele.title')} testId="step-celebration">
      {selected && lessonId ? (
        <CharacterChooser key={selected} contextId={context.id} lessonId={lessonId} studentId={selected}
          onClose={() => (children.length <= 1 ? close() : backToCard())}
          onChosen={() => {
            if (children.length <= 1) return close();
            setCompleted({ batchId: batchId!, contextId: context.id, students: [...chosen, selected] });
            backToCard();
          }} />
      ) : content}
    </Modal>
  );
}
