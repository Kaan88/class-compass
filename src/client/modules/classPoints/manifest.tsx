/**
 * Class Points (S38a, D-219, D-220, D-226): the board's ONE "Points and achievements" button and give
 * screen (it takes the Achievements slot's place while both are on), the S strip box, the marks on the
 * student cards, and the teacher pages (rules editor, class overview).
 */
import { ClassPointsPage } from '../../routes/teacher/ClassPointsOverview.tsx';
import { ClassPointsRulesPage } from '../../routes/teacher/ClassPointsRules.tsx';
import { IconCharacter, IconFlag, IconPlus, IconStar } from '../../ui/icons.tsx';
import { defineClientModule, type DashboardSlot } from '../types.ts';
import { classPointsCardAddon } from './cardAddon.tsx';
import { classPointsInvalidation } from './classPointsClient.ts';
import { ClassPointsSlot, dockLabelFor } from './GiveScreen.tsx';
import { CharacterLibrary } from './CharacterLibrary.tsx';

export const classPointsDashboardSlot: DashboardSlot = {
  key: 'classPoints',
  module: 'classPoints',
  order: 125,
  dock: { Icon: IconStar, label: 'classPoints.name', labelFor: dockLabelFor },
  Component: ClassPointsSlot,
};

export const classPointsClientManifest = defineClientModule({
  key: 'classPoints',
  policyKey: 'classPoints',
  i18nNamespace: 'classPoints',
  dashboardSlots: [classPointsDashboardSlot],
  studentCardAddons: [classPointsCardAddon],
  invalidations: [classPointsInvalidation],
  teacherPages: [
    { key: 'classPoints', path: 'class-points', labelKey: 'classPoints.overview.title', Icon: IconPlus, order: 116, group: 'today', module: 'classPoints', Component: ClassPointsPage },
    { key: 'classPointsRules', path: 'class-points-rules', labelKey: 'classPoints.rules.title', Icon: IconFlag, order: 117, group: 'setup', setupTab: 'progress', module: 'classPoints', Component: ClassPointsRulesPage },
    { key: 'classPointCharacters', path: 'class-points-characters', labelKey: 'classPoints.character.library', Icon: IconCharacter, order: 118, group: 'setup', setupTab: 'progress', module: 'classPoints', Component: CharacterLibrary },
  ],
});
