/**
 * Screens for the student page sections the server contributes (`studentPage` in server manifests,
 * shared `StudentPageSection` union). Since S14d (D-151, refines D-085) the page is a home screen of
 * tiles plus short-step screens: each section key lists its tiles and the screen each tile opens
 * (type-checked: a new key in the union needs an entry here). Kept apart from the client module
 * manifests so the student bundle does not load the teacher app.
 */
import type { ReactNode } from 'react';
import type { StudentPage, StudentPageSection } from '../../shared/contracts/goals.ts';
import type { MessageKey } from '../../shared/i18n/index.ts';
import { FULL_VIEW, type StudentPageView } from '../../shared/studentPage.ts';
import { IconAvatar, IconClipboardCheck, IconPlus, IconStar, IconTarget, IconTrophy, IconUpload } from '../ui/icons.tsx';
import { AchievementsSection } from './AchievementsSection.tsx';
import { HomeworkSection, homeworkToDo, localToday } from './HomeworkSection.tsx';
import type { NavApi, Screen } from './nav.ts';
import { preloadable } from './preloadable.ts';
import { GoalScreen, MyGoals, preloadAddWork } from './screens/MyGoals.tsx';
import { StudentFace } from './StudentFace.tsx';

/**
 * The writing screens (New goal, How is it going?, Show my work) with the text checks and sentence
 * starters they share are lazy chunks (S26c, D-191; budget D-151): the page renders without them and
 * `preloadWritingScreens` fetches them right after the page has rendered (so a visit still downloads
 * them; the saving is in what must load and parse before the first render). A screen opened after the
 * preload renders at once, without a "Loading…" frame (`preloadable`); only one opened before its chunk
 * has arrived shows the screen frame's "Loading…". My goals and the one-goal screen (the home path, S47)
 * stay eager; "Add my work" (S27b, D-194) is lazy the same way and preloaded with them.
 */
const newGoal = preloadable(() => import('./screens/NewGoal.tsx').then((m) => m.NewGoal));
const howIsItGoing = preloadable(() => import('./screens/HowIsItGoing.tsx').then((m) => m.HowIsItGoing));
const showMyWork = preloadable(() => import('./screens/ShowMyWork.tsx').then((m) => m.ShowMyWork));
// "My points" (S38d) is a lazy chunk too: the page renders without it and it is preloaded with the writing screens.
const classPoints = preloadable(() => import('./ClassPointsSection.tsx').then((m) => m.ClassPointsSection));
const ClassPointsScreen = classPoints.Screen;
const NewGoal = newGoal.Screen;
const HowIsItGoing = howIsItGoing.Screen;
const ShowMyWork = showMyWork.Screen;

/**
 * The Simple layout's own screens (S47c, D-271): New goal in two steps, How is it going? with three or
 * five faces, the achievements grid and the well-done card. Lazy chunks with their own stylesheet
 * (`simple/simple.css`), preloaded only when the page has a Simple subject. Show my work and "Add my
 * work" are the writing screens above in their Simple form.
 */
const simpleNewGoal = preloadable(() => import('./simple/NewGoal.tsx').then((m) => m.SimpleNewGoal));
const simpleHow = preloadable(() => import('./simple/HowIsItGoing.tsx').then((m) => m.SimpleHowIsItGoing));
const simpleAchievements = preloadable(() => import('./simple/Achievements.tsx').then((m) => m.SimpleAchievements));
const doneCard = preloadable(() => import('./simple/DoneCard.tsx').then((m) => m.DoneCard));
const SimpleNewGoal = simpleNewGoal.Screen;
const SimpleHowIsItGoing = simpleHow.Screen;
const SimpleAchievements = simpleAchievements.Screen;
/** The well-done card after a save in Simple (D-271). */
export const DoneCard = doneCard.Screen;

/** Fetches the lazy writing screens in the background (errors are ignored here; opening a screen loads it). */
export function preloadWritingScreens(): Promise<void> {
  return Promise.all([newGoal.preload, howIsItGoing.preload, showMyWork.preload, classPoints.preload, preloadAddWork].map((load) => load().catch(() => undefined))).then(() => undefined);
}

/** Fetches the Simple screens and the well-done card (a page with a Simple subject, after its first render). */
export function preloadSimpleScreens(): Promise<void> {
  return Promise.all([simpleNewGoal.preload, simpleHow.preload, simpleAchievements.preload, doneCard.preload].map((load) => load().catch(() => undefined))).then(() => undefined);
}

export type SectionKey = StudentPageSection['key'];
type DataOf<K extends SectionKey> = Extract<StudentPageSection, { key: K }>['data'];

/** What a section screen gets: its data, the subject, the media flags and the page navigation. */
export interface ScreenProps<D> {
  data: D;
  subjectId: string;
  media: StudentPage['media'];
  nav: NavApi['nav'];
  go: NavApi['go'];
  finish: NavApi['finish'];
  /** One step back (Back), with the "Saved" line to say there (S47, D-270). */
  back?: NavApi['back'];
  /** The well-done card over this screen (Simple's "I did it!", S47c, D-271). */
  showCard?: NavApi['showCard'];
  /** The id of the screen's h1 (for a section that names itself with it). */
  titleId: string;
  /** The subject's page view (S47, D-260): which tiles are on, faces, ways. Without it: today's Full page. */
  view?: StudentPageView;
}

/** A small count on a home tile (S47): the points total with its star, or the homework still to do. */
export type TileMark = { kind: 'points'; total: number } | { kind: 'todo'; count: number };

export interface SectionScreen<K extends SectionKey> {
  screen: Screen;
  label: MessageKey;
  Icon: () => React.JSX.Element;
  /**
   * Whether the screen can be opened for this subject's view (default: its tile is on, D-262). My goals
   * and the one-goal screen are always open (S47, D-266): they are no tiles, home leads to them.
   */
  on?: (view: StudentPageView) => boolean;
  /** Not a tile on home (My goals, one goal): only a screen. */
  tile?: false;
  /** Shown only when this is true for the section's data (default: always). */
  show?: (data: DataOf<K>) => boolean;
  /** A small "New!" mark on the tile. */
  isNew?: (data: DataOf<K>) => boolean;
  /** A count on the tile (points, homework to do). */
  mark?: (data: DataOf<K>) => TileMark | null;
  render: (p: ScreenProps<DataOf<K>>) => ReactNode;
}

const FaceIcon = () => <StudentFace value={4} />;
/** The subject's page is Simple (S47c): its own screens for New goal, How is it going? and the achievements. */
const isSimple = (p: { view?: StudentPageView | undefined }) => p.view?.layout === 'simple';
const always = () => true;

export const STUDENT_SECTIONS: { [K in SectionKey]: Array<SectionScreen<K>> } = {
  goals: [
    { screen: 'goals', label: 'student.tile.goals', Icon: IconTarget, on: always, tile: false, render: (p) => <MyGoals {...p} /> },
    { screen: 'goal', label: 'student.goal.title', Icon: IconTarget, on: always, tile: false, render: (p) => <GoalScreen {...p} /> },
    // Full: a tile; Simple: the button inside My goals (S47c). Either way the screen opens only while the child may add a goal.
    { screen: 'newGoal', label: 'student.tile.newGoal', Icon: IconPlus, on: (v) => v.newGoal, show: (d) => d.canWrite, render: (p) => (isSimple(p) ? <SimpleNewGoal {...p} /> : <NewGoal {...p} />) },
    { screen: 'howIsItGoing', label: 'student.tile.howIsItGoing', Icon: FaceIcon, show: (d) => d.canWrite, render: (p) => (isSimple(p) ? <SimpleHowIsItGoing {...p} /> : <HowIsItGoing {...p} />) },
    { screen: 'showMyWork', label: 'student.tile.showMyWork', Icon: IconUpload, render: (p) => <ShowMyWork {...p} /> },
  ],
  achievements: [
    {
      screen: 'achievements',
      label: 'student.tile.achievements',
      Icon: IconTrophy,
      isNew: (d) => d.earned.some((b) => b.isNew),
      render: (p) => (isSimple(p) ? <SimpleAchievements data={p.data} titleId={p.titleId} /> : <AchievementsSection data={p.data} subjectId={p.subjectId} titleId={p.titleId} />),
    },
  ],
  classPoints: [
    {
      screen: 'points',
      label: 'student.tile.points',
      Icon: IconStar,
      isNew: (d) => [d, ...d.others].some((c) => c.fresh.some((r) => !r.quiet)),
      mark: (d) => ({ kind: 'points', total: d.total }),
      render: (p) => <ClassPointsScreen data={p.data} titleId={p.titleId} />,
    },
  ],
  homework: [
    {
      screen: 'homework',
      label: 'student.tile.homework',
      Icon: IconClipboardCheck,
      mark: (d) => {
        const count = homeworkToDo(d.assignments, localToday());
        return count ? { kind: 'todo', count } : null;
      },
      render: (p) => <HomeworkSection data={p.data} subjectId={p.subjectId} titleId={p.titleId} />,
    },
  ],
};

/**
 * The order of the tiles on home for a subject's page view (S47, D-260): the tiles the teacher switched
 * on, in their order. My goals is no tile (the goal card and "All my goals" lead to it, D-266); Simple's
 * New goal is a button inside My goals, never a tile.
 */
export function homeOrder(view: StudentPageView): Screen[] {
  return view.tiles.filter((k) => !(view.layout === 'simple' && k === 'newGoal'));
}

export interface Tile {
  screen: Screen;
  label: MessageKey;
  Icon: () => React.JSX.Element;
  isNew: boolean;
  mark: TileMark | null;
  /** Whether this screen is a tile on home (false: My goals and the one-goal screen). */
  tile: boolean;
  render: (p: Omit<ScreenProps<unknown>, 'data'>) => ReactNode;
}

/**
 * Every screen of one subject the child can open (S47, D-266): My goals and the one-goal screen while
 * the subject has goals, and the screens of the sections it has whose tile its view has on (a tile off
 * is a feature off, D-262). Without a view: today's Full page.
 */
export function screensOf(sections: readonly StudentPageSection[], view: StudentPageView = FULL_VIEW): Tile[] {
  const order = homeOrder(view);
  const out: Tile[] = [];
  for (const section of sections) {
    const list = STUDENT_SECTIONS[section.key] as Array<SectionScreen<SectionKey>> | undefined;
    for (const s of list ?? []) {
      const data = section.data as DataOf<SectionKey>;
      if (s.show && !(s.show as (d: unknown) => boolean)(data)) continue;
      if (!(s.on ?? ((v: StudentPageView) => v.tiles.includes(s.screen as never)))(view)) continue;
      out.push({
        screen: s.screen,
        label: s.label,
        Icon: s.Icon,
        isNew: s.isNew ? (s.isNew as (d: unknown) => boolean)(data) : false,
        mark: s.mark ? (s.mark as (d: unknown) => TileMark | null)(data) : null,
        tile: s.tile !== false && order.includes(s.screen),
        render: (p) => (s.render as (q: ScreenProps<unknown>) => ReactNode)({ view, ...p, data }),
      });
    }
  }
  return out;
}

/** My avatar belongs to no section (core, per child): a tile of its own where the teacher has it on. */
const AVATAR_TILE: Tile = { screen: 'avatar', label: 'student.tile.avatar', Icon: IconAvatar, isNew: false, mark: null, tile: true, render: () => null };

/** The tiles on home of one subject, in the teacher's order (S47, D-260): My goals is not one of them (D-266). */
export function tilesOf(sections: readonly StudentPageSection[], view: StudentPageView = FULL_VIEW): Tile[] {
  const order = homeOrder(view);
  const tiles = screensOf(sections, view).filter((x) => x.tile);
  if (order.includes('avatar')) tiles.push(AVATAR_TILE);
  return tiles.sort((a, b) => order.indexOf(a.screen) - order.indexOf(b.screen));
}
