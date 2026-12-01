/**
 * Class Points on the classroom screen (S38a, D-219, D-220, D-226): the ONE give screen of the board's
 * "Points and achievements" button. Choose children (one, several, a group of this lesson, "Everyone
 * here"), tap a rule: the points are given at once (no PIN, works offline), with Undo for 10 minutes. The
 * plus and minus rules are two framed groups, plus first. "Given this lesson" lists this lesson's gives
 * with Undo (minus lines with names: the rule 7 exception, D-220). When Achievements is on, its panel is
 * the second tab (`giveTabs`); when only one of the two modules is on, only its part shows and the
 * button keeps its name.
 *
 * Minus points: no sound, no animation, no colour alone (the minus group has its own icon, a dashed frame
 * and the signed value in words and signs).
 */
import { useState } from 'react';
import { isAway } from '../../../domain/attendance.ts';
import { signedValue } from '../../../shared/classPoints.ts';
import { classroomCharacterImage } from '../../../shared/contracts/classPointCharacters.ts';
import type { PointRule } from '../../../shared/contracts/classPoints.ts';
import { pickText, type MessageKey } from '../../../shared/i18n/index.ts';
import { GLYPHS } from '../../achievements/icons.tsx';
import { urlFor } from '../../lib/api.ts';
import { useI18n } from '../../lib/i18n.tsx';
import { Button, IconButton } from '../../ui/Button.tsx';
import { IconCharacter, IconCheck, IconMinus, IconPlus, IconStar, IconUndo } from '../../ui/icons.tsx';
import { PanelHead } from '../../ui/Layout.tsx';
import { GroupPicto } from '../../ui/pictos.tsx';
import { Avatar } from '../../ui/Students.tsx';
import { Tabs } from '../../ui/Tabs.tsx';
import { awaitCommand, useLessonGroups, useLessonRoster } from '../lessons/lessonClient.ts';
import { giveTabsFor } from '../registry.ts';
import type { ClassroomContext, DashboardSlotProps } from '../types.ts';
import { CharacterChooser } from './CharacterChooser.tsx';
import { giveToStudents, restoreAfterRefusedUndo, undoConfirmed, undoGive, useChanges, useClassPointsView, usePointsState } from './classPointsClient.ts';

/** The button's name: "Points and achievements" while both modules are on, "Give points" when it is alone (S45: "Class Points" is the box). */
export const dockLabelFor = (context: ClassroomContext): MessageKey => (giveTabsFor(context, 'classPoints').length ? 'classPoints.dockBoth' : 'classPoints.give');

/** A rule's picture: the badge glyph alone (no tier frame), drawn in the text colour. */
export function RuleIcon({ icon, size = '1.4em' }: { icon: string; size?: string }) {
  const d = (GLYPHS as Record<string, string>)[icon] ?? GLYPHS.star;
  return (
    <svg viewBox="0 0 24 24" width={size} height={size} fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" focusable="false" className="cc-rule-icon">
      <path d={d} />
    </svg>
  );
}

/** Up to three names are said; more are counted. */
const NAMED_MAX = 3;

function PointsTab({ context, lesson, presentation }: DashboardSlotProps) {
  const { t, locale } = useI18n();
  const lessonId = lesson.id;
  const q = useClassPointsView(context.id, lessonId);
  const roster = useLessonRoster(context.id, lessonId).data?.students ?? [];
  const groups = useLessonGroups(context.id, roster);
  const [picked, setPicked] = useState<string[]>([]);
  // The last give of this screen: only its id. What the banner says comes from the live list below, so a line taken back elsewhere
  // (a void of one child) is never named again here, and a minus is never named in the banner at all.
  const [result, setResult] = useState<{ batchId: string } | null>(null);
  const [note, setNote] = useState<{ text: string; kind: 'info' | 'error' } | null>(null);
  const [choosingFor, setChoosingFor] = useState<string | null>(null);
  // Totals and chosen characters come from the polled lesson state, the same numbers the board cards show.
  const state = usePointsState(context.id);
  // Placed as a box the screen stays on the classroom display for the whole lesson (D-239): a minus is named in its list only while
  // its 30 seconds run (the same lines the cards and the Class Points box show, D-220), so the box never becomes a standing history.
  const onBoard = presentation === 'box';
  const { shown } = useChanges(onBoard ? state : null);
  const characterButtonId = (studentId: string) => `cc-points-character-${context.id}-${studentId}`;
  const here = roster.filter((s) => !isAway(s.effective));
  const nameOf = (id: string) => roster.find((s) => s.id === id)?.fullName ?? '';
  const who = (ids: readonly string[]) => (ids.length <= NAMED_MAX ? ids.map(nameOf).join(', ') : t('classPoints.children', { count: ids.length }));
  const allPicked = here.length > 0 && here.every((s) => picked.includes(s.id));
  // A group's children who are here: an absent child is never ticked, counted or given a point through a group.
  const presentIn = (ids: readonly string[]) => ids.filter((id) => here.some((s) => s.id === id));
  const groupPicked = (ids: readonly string[]) => {
    const present = presentIn(ids);
    return present.length > 0 && present.every((id) => picked.includes(id));
  };
  const toggleGroup = (ids: readonly string[]) => {
    const present = presentIn(ids);
    setPicked((p) => (groupPicked(ids) ? p.filter((x) => !present.includes(x)) : [...p, ...present.filter((x) => !p.includes(x))]));
  };
  const data = q.data;
  if (!data?.enabled) return null;
  const plus = data.pointRules.filter((r) => r.value > 0);
  const minus = data.pointRules.filter((r) => r.value < 0);
  const ruleText = (r: { label: PointRule['label'] }) => pickText(r.label, locale);

  const give = async (rule: PointRule) => {
    if (!picked.length) return;
    const studentIds = [...picked];
    setPicked([]);
    setNote(null);
    const batchId = await giveToStudents({ contextId: context.id, lessonId, rule, studentIds });
    setResult({ batchId });
    awaitCommand(batchId).catch((err: unknown) => {
      setResult(null);
      // A rule changed after the tap is refused with its own calm words; anything else is the general "not saved".
      const why = err instanceof Error ? err.message : '';
      setNote({ text: t(why === 'RULE_CHANGED' ? 'classPoints.giveRuleChanged' : why === 'RULE_NOT_CONFIRMED' ? 'classPoints.giveNotConfirmed' : 'classPoints.giveFailed'), kind: 'error' });
    });
  };
  const undo = (batchId: string) => {
    void undoGive({ contextId: context.id, lessonId, batchId })
      .then((opId) => awaitCommand(opId))
      .then(() => {
        undoConfirmed(batchId);
        setResult((r) => (r?.batchId === batchId ? null : r));
        setNote({ text: t('classPoints.undone'), kind: 'info' });
      })
      .catch(() => {
        setNote({ text: t('classPoints.undoFailed'), kind: 'error' });
        restoreAfterRefusedUndo(context.id);
      });
  };
  const resultGive = result ? data.gives.find((g) => g.batchId === result.batchId) : undefined;
  // On the board: a plus as it is; a minus in full while its line is live, then only "Saved." with Undo, and nothing once Undo is over.
  const listed = data.gives.flatMap((g) => {
    if (!onBoard || g.value > 0 || shown.some((c) => c.batchId === g.batchId)) return [{ g, quiet: false }];
    return g.undoable ? [{ g, quiet: true }] : [];
  });

  // Changing a child's character takes the screen's place (no second dialog); the ticks and the result wait behind it.
  const choosing = choosingFor ? roster.find((s) => s.id === choosingFor) : undefined;
  if (choosing) {
    const done = () => {
      setChoosingFor(null);
      // The focus goes back to the button that opened the chooser, once it is drawn again.
      setTimeout(() => document.getElementById(characterButtonId(choosing.id))?.focus(), 0);
    };
    return (
      <div className="cc-stack cc-points cc-points__choosing" data-testid="points-choosing">
        <p className="cc-h3" data-testid="points-choosing-name">
          {choosing.fullName}
        </p>
        <CharacterChooser key={choosing.id} contextId={context.id} lessonId={lessonId} studentId={choosing.id} onClose={done} />
      </div>
    );
  }

  const ruleButton = (r: PointRule) => (
    <Button key={r.id} className="cc-points-rule" isDisabled={picked.length === 0} onPress={() => void give(r)} data-testid="points-rule" data-sign={r.value > 0 ? 'plus' : 'minus'}>
      <RuleIcon icon={r.icon} />
      <span className="cc-points-rule__label">{ruleText(r)}</span>
      <strong className="cc-points-rule__value" aria-hidden="true">
        {signedValue(r.value)}
      </strong>
      <span className="cc-visually-hidden">{t(r.value > 0 ? 'classPoints.valuePlus' : 'classPoints.valueMinus', { count: Math.abs(r.value) })}</span>
    </Button>
  );

  return (
    <div className="cc-stack cc-points" data-testid="points-screen">
      <fieldset className="cc-stack cc-points__children">
        <legend className="cc-h3">{t('classPoints.chooseChildren')}</legend>
        <div className="cc-points__pickrow">
          <label className="cc-tick cc-tick--choice">
            <input type="checkbox" checked={allPicked} onChange={(e) => setPicked(e.target.checked ? here.map((s) => s.id) : [])} data-testid="points-everyone" />
            <span>{t('classPoints.everyone')}</span>
          </label>
          <span className="cc-muted" role="status" data-testid="points-picked">
            {t('classPoints.picked', { count: picked.length })}
          </span>
        </div>
        {groups.length ? (
          <div className="cc-points__groups" role="group" aria-label={t('classPoints.groupsTitle')} data-testid="points-groups">
            {groups.map((g) => (
              <Button key={g.id} aria-pressed={groupPicked(g.memberIds)} onPress={() => toggleGroup(g.memberIds)} data-testid="points-group">
                {groupPicked(g.memberIds) ? <IconCheck /> : null}
                <GroupPicto icon={g.icon} size="1.4em" />
                <span>{pickText(g.name, locale)}</span>
                <span className="cc-muted">{t('classPoints.children', { count: presentIn(g.memberIds).length })}</span>
              </Button>
            ))}
          </div>
        ) : null}
        <div className="cc-points__students">
          {roster.map((s) => {
            // S45 (D-235): the child's character (else the avatar), the total from 0 up (never a minus count, D-220)
            // and a button to change the character right here, by the same rule as the tapped card.
            const total = state?.totals[s.id] ?? 0;
            const pictureId = state?.characterPictures?.[s.id];
            return (
              <div key={s.id} className="cc-points__child" data-testid="points-child">
                <label className="cc-tick cc-tick--choice" data-away={isAway(s.effective) ? '' : undefined}>
                  <input type="checkbox" checked={picked.includes(s.id)} disabled={isAway(s.effective)} onChange={(e) => setPicked((p) => (e.target.checked ? [...p, s.id] : p.filter((x) => x !== s.id)))} data-testid="points-student" />
                  <Avatar name={s.fullName} id={s.id} hue={s.avatarHue} initials={s.initials} size="sm" replacementPictureUrl={pictureId ? urlFor(classroomCharacterImage, { contextId: context.id, pictureId }) : undefined} />
                  <span className="cc-points__child-text">
                    <span className="cc-points__child-name">{s.fullName}</span>
                    {state ? (
                      <span className="cc-points__child-total" data-testid="points-child-total">
                        <IconStar />
                        <span aria-hidden="true">{total}</span>
                        <span className="cc-visually-hidden">{t('classPoints.cardTotalLabel', { count: total })}</span>
                      </span>
                    ) : null}
                  </span>
                </label>
                {state ? (
                  <IconButton
                    id={characterButtonId(s.id)}
                    className="cc-points__child-character"
                    icon={<IconCharacter />}
                    label={t('classPoints.character.changeFor', { name: s.fullName })}
                    hideLabel
                    onPress={() => setChoosingFor(s.id)}
                    data-testid="points-child-character"
                  />
                ) : null}
              </div>
            );
          })}
        </div>
      </fieldset>

      {data.pointRules.length === 0 ? <p className="cc-muted">{t('classPoints.noRules')}</p> : null}
      <div className="cc-points__rules">
        {plus.length ? (
          <fieldset className="cc-points-group" data-sign="plus" data-testid="points-plus">
            <legend className="cc-points-group__legend">
              <IconPlus />
              {t('classPoints.plusGroup')}
            </legend>
            <div className="cc-points-group__list">{plus.map(ruleButton)}</div>
          </fieldset>
        ) : null}
        {minus.length ? (
          <fieldset className="cc-points-group" data-sign="minus" data-testid="points-minus">
            <legend className="cc-points-group__legend">
              <IconMinus />
              {t('classPoints.minusGroup')}
            </legend>
            <div className="cc-points-group__list">{minus.map(ruleButton)}</div>
          </fieldset>
        ) : null}
      </div>
      {picked.length === 0 && data.pointRules.length ? <p className="cc-muted">{t('classPoints.chooseFirst')}</p> : null}

      <div className="cc-points__result" role="status" aria-live="polite" data-testid="points-result">
        {note ? <span className={note.kind === 'error' ? 'cc-field__error' : 'cc-muted'}>{note.text}</span> : null}
        {result && resultGive ? (
          <span className="cc-row">
            <span data-testid="points-result-text">{resultGive.value < 0 ? t('classPoints.savedNeutral') : t('classPoints.givenLine', { who: who(resultGive.studentIds), value: signedValue(resultGive.value), rule: pickText(resultGive.label, locale) })}</span>
            {resultGive.undoable ? (
              <Button size="small" onPress={() => undo(result.batchId)} data-testid="points-undo-last">
                <IconUndo />
                {t('classPoints.undo')}
              </Button>
            ) : null}
          </span>
        ) : null}
      </div>

      <section className="cc-stack cc-points__given" aria-labelledby={`cc-points-given-${context.id}`} data-testid="points-given">
        <h3 className="cc-h3" id={`cc-points-given-${context.id}`}>
          {t('classPoints.thisLesson')}
        </h3>
        {listed.length === 0 ? (
          <p className="cc-muted">{t('classPoints.thisLessonNone')}</p>
        ) : (
          <ul className="cc-stack">
            {listed.map(({ g, quiet }) => quiet ? (
              // Nothing on this line says who, which rule or which sign (D-239); Undo is what it is still there for.
              <li key={g.batchId} className="cc-row" data-testid="points-given-quiet">
                <span>{t('classPoints.savedNeutral')}</span>
                <Button size="small" className="cc-push-right" onPress={() => undo(g.batchId)} data-testid="points-undo">
                  <IconUndo />
                  {t('classPoints.undo')}
                </Button>
              </li>
            ) : (
              <li key={g.batchId} className="cc-row" data-sign={g.value > 0 ? 'plus' : 'minus'} data-testid="points-given-line">
                <RuleIcon icon={g.icon} />
                <span>{t('classPoints.givenLine', { who: who(g.studentIds), value: signedValue(g.value), rule: pickText(g.label, locale) })}</span>
                {g.undoable ? (
                  <Button size="small" className="cc-push-right" onPress={() => undo(g.batchId)} data-testid="points-undo">
                    <IconUndo />
                    {t('classPoints.undo')}
                  </Button>
                ) : null}
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}

/** The full give screen: the Points part, with the other modules' tabs (Achievements) beside it when they are on. */
function GiveScreen(props: DashboardSlotProps) {
  const { t } = useI18n();
  const tabs = giveTabsFor(props.context, 'classPoints');
  if (!tabs.length) return <PointsTab {...props} />;
  return (
    <Tabs
      label={t(dockLabelFor(props.context))}
      items={[
        { id: 'points', label: t('classPoints.tab.points'), content: <PointsTab {...props} /> },
        ...tabs.map((tab) => ({ id: tab.key, label: t(tab.label), content: <tab.Component {...props} presentation="dock" /> })),
      ]}
    />
  );
}

/**
 * The give screen's slot (S45, D-234): behind the dock button it is the screen itself; placed as a box of
 * the board it is the same screen under its own heading, like every other panel. The box the class reads
 * (the last points given) is a separate slot, `PointsBoard`.
 */
export function ClassPointsSlot(props: DashboardSlotProps) {
  const { t } = useI18n();
  if (props.presentation !== 'box') return <GiveScreen {...props} />;
  const titleId = `cc-points-panel-${props.context.id}`;
  return (
    <section className="cc-card cc-stack cc-points-panel" aria-labelledby={titleId} data-testid="points-panel">
      <PanelHead id={titleId} title={t(dockLabelFor(props.context))} icon={<IconStar />} />
      <GiveScreen {...props} />
    </section>
  );
}
