/**
 * Class Points (S38a, D-219, D-220, D-226): the board's ONE "Points and achievements" button and give
 * screen (it takes the Achievements slot's place while both are on), the S strip box, the marks on the
 * student cards, and the teacher pages (rules editor, class overview).
 */
import { useQuery } from '@tanstack/react-query';
import { privilegesOwed } from '../../../shared/contracts/classPointsSteps.ts';
import { call } from '../../lib/api.ts';
import { ClassPointsPage } from '../../routes/teacher/ClassPointsOverview.tsx';
import { ClassPointsPrivilegesPage, OWED_COUNT_KEY } from '../../routes/teacher/ClassPointsPrivileges.tsx';
import { ClassPointsRulesPage } from '../../routes/teacher/ClassPointsRules.tsx';
import { ClassPointsStepsPage } from '../../routes/teacher/ClassPointsSteps.tsx';
import { IconCalendar, IconCharacter, IconFlag, IconPlus, IconStar, IconUp } from '../../ui/icons.tsx';
import { defineClientModule, type DashboardSlot } from '../types.ts';
import { classPointsCardAddon } from './cardAddon.tsx';
import { classPointsInvalidation, RulesWarmWatcher } from './classPointsClient.ts';
import { ClassPointsSlot, dockLabelFor } from './GiveScreen.tsx';
import { PointsBoard } from './PointsBoard.tsx';
import { CharacterLibrary } from './CharacterLibrary.tsx';
import { StepCelebrationWatcher } from './StepCelebration.tsx';

export const classPointsDashboardSlot: DashboardSlot = {
  key: 'classPoints',
  module: 'classPoints',
  order: 125,
  dock: { Icon: IconStar, label: 'classPoints.give', labelFor: dockLabelFor },
  Component: ClassPointsSlot,
};

/**
 * S45 (D-234): the box the class reads (the last points given), separate from the give button. It is never
 * a dock button: it is on the board from the start beside the counters, and parked (in the layout's dock list, not
 * drawn) when the teacher takes it off or the row has no room (`BOX_CATALOGUE.classPointsBoard`).
 */
export const classPointsBoardSlot: DashboardSlot = {
  key: 'classPointsBoard',
  module: 'classPoints',
  order: 126,
  boxLabel: 'classPoints.boxName',
  Component: PointsBoard,
};

/** The number of privileges waiting, polled every minute (a background poll, PIN-7); nothing while none are owed. */
function useOwedCount(): number | null {
  const q = useQuery({ queryKey: OWED_COUNT_KEY, queryFn: () => call(privilegesOwed, {}), refetchInterval: 60_000, refetchIntervalInBackground: false, staleTime: 15_000 });
  return q.data?.owed ?? null;
}

export const classPointsClientManifest = defineClientModule({
  key: 'classPoints',
  policyKey: 'classPoints',
  i18nNamespace: 'classPoints',
  dashboardSlots: [classPointsDashboardSlot, classPointsBoardSlot],
  studentCardAddons: [classPointsCardAddon],
  invalidations: [classPointsInvalidation],
  // Celebrates a reward step on every board that has this lesson open, also one reached from another device (D-224).
  boardWatchers: [
    { key: 'classPointsSteps', Component: StepCelebrationWatcher },
    // Keeps the give screen's rules in the offline copy of the classroom (no names, no lines).
    { key: 'classPointsRules', Component: RulesWarmWatcher },
  ],
  teacherPages: [
    { key: 'classPoints', path: 'class-points', labelKey: 'classPoints.overview.title', Icon: IconPlus, order: 116, group: 'today', module: 'classPoints', Component: ClassPointsPage },
    { key: 'classPointsRules', path: 'class-points-rules', labelKey: 'classPoints.rules.title', Icon: IconFlag, order: 117, group: 'setup', setupTab: 'progress', module: 'classPoints', Component: ClassPointsRulesPage },
    { key: 'classPointsSteps', path: 'class-points-steps', labelKey: 'classPoints.steps.title', Icon: IconUp, order: 121, group: 'setup', setupTab: 'progress', module: 'classPoints', Component: ClassPointsStepsPage },
    { key: 'classPointsPrivileges', path: 'class-points-privileges', labelKey: 'classPoints.priv.title', Icon: IconCalendar, order: 119, group: 'today', module: 'classPoints', useBadge: useOwedCount, Component: ClassPointsPrivilegesPage },
    { key: 'classPointCharacters', path: 'class-points-characters', labelKey: 'classPoints.character.library', Icon: IconCharacter, order: 118, group: 'setup', setupTab: 'progress', module: 'classPoints', Component: CharacterLibrary },
  ],
});
