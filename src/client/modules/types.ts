/**
 * Client module manifest types (SX, D-069; ARCHITECTURE §2). Each folder under `src/client/modules/`
 * has ONE `manifest.tsx` that lists what the module contributes to the app:
 * - classroom: dashboard slots (boxes or dock buttons of the classroom board, S14b), Start Lesson
 *   steps (each adds its part of the 'lesson.start' command), End Lesson step screens (matching the
 *   server's steps by key), student-card add-ons;
 * - teacher area: menu entries + their routes (PIN-gated inside TeacherLayout), a class settings panel;
 * - outbox: which queries to refresh after the module's commands;
 * - i18n: the key namespace its strings live under (test-enforced in en + tr).
 * A piece is shown only while its module (policyKey) is enabled for the class+subject; nothing is
 * shown for modules that contribute nothing, so the classroom never displays a placeholder (D-052).
 */
import type { ComponentType, ReactNode } from 'react';
import type { EffectiveAttendance } from '../../domain/attendance.ts';
import type { LessonCommandPayload, LessonState } from '../../shared/contracts/lessons.ts';
import type { ContextModule, MediaModule, PolicyKey } from '../../shared/modules.ts';
import type { MessageKey } from '../../shared/i18n/index.ts';
import type { CommandInvalidation } from '../lib/outbox-client.ts';
import type { StudentCardLine, StudentCardMark, StudentCardTag } from '../ui/Students.tsx';
import type { LessonStateData } from './lessons/lessonClient.ts';

export interface ClassroomContext {
  id: string;
  classId: string;
  className: string;
  subjectName: { en?: string | undefined; tr?: string | undefined };
  timezone: string;
  modules: Partial<Record<ContextModule, boolean>>;
  /** Class language mode (S13a, D-099); absent in older callers = English only. */
  mainLanguage?: 'en' | 'tr';
  secondLanguageEnabled?: boolean;
  /** Quote of the day on the classroom top bar (S13b); absent = on. */
  quoteEnabled?: boolean;
}

/**
 * How a dashboard slot is shown on the classroom board (S14b, D-148): as a box in a row of the board,
 * or inside the full-screen view that its dock button opens.
 */
export type SlotPresentation = 'box' | 'dock';

export interface DashboardSlotProps {
  context: ClassroomContext;
  lesson: LessonState;
  presentation: SlotPresentation;
}

/**
 * The slot's button in the board's dock (S14b): icon, label and an optional short badge (a hook,
 * called on every render of the button). A badge is shown to the class, so it never carries a
 * sensitive count (no levels, no Secret Student identities, no private data).
 */
export interface DockSpec {
  Icon: ComponentType;
  label: MessageKey;
  /**
   * S38a (D-226): the button's name when it depends on which modules are on for the class (the one
   * "Points and achievements" button is named after the module when only one of the two is on). Not a
   * hook: it reads `context.modules` only. Absent = `label`.
   */
  labelFor?: (context: ClassroomContext) => MessageKey;
  useBadge?: (context: ClassroomContext, lesson: LessonState) => string | null;
}

export interface DashboardSlot {
  /**
   * The slot's box on the classroom board: a key of `BOX_CATALOGUE` (`shared/classroomLayout.ts`,
   * test-enforced), which holds its default place (row or dock) and minimum size.
   */
  key: string;
  module: ContextModule | null;
  order: number;
  /**
   * With a dock spec the dock shows a button that opens the slot in a full-screen view; without one
   * the slot renders its own control in the dock (the attendance button and its dialog).
   */
  dock?: DockSpec;
  /** S45 (D-234): the name of a box that is never a dock button (a `parked` box of the catalogue), for the layout editor. */
  boxLabel?: MessageKey;
  /**
   * S38a (D-226): the key of another slot this one is merged into. While that slot's module is on for
   * the class+subject this slot is not offered (no box, no dock button): the other slot shows it as a
   * tab (`giveTabs`). The box key stays in `BOX_KEYS`, so a stored layout stays valid.
   */
  mergesInto?: string;
  /** May render nothing (null) when it has nothing to show for this lesson. */
  Component: ComponentType<DashboardSlotProps>;
}

/**
 * S38a (D-226): a tab of the combined give screen ("Points and achievements") that another module
 * offers: `into` is the key of the slot that hosts the tabs. Shown while the offering module is on.
 * It renders in the full-screen view (`presentation="dock"`).
 */
export interface GiveTab {
  key: string;
  into: string;
  module: ContextModule;
  order: number;
  label: MessageKey;
  Component: ComponentType<DashboardSlotProps>;
}

/** What a Start Lesson step may add to 'lesson.start' (the flow owns the context and date). */
export type StartLessonContribution = Partial<Omit<LessonCommandPayload<'lesson.start'>, 'contextId' | 'localDate'>>;

export interface StartStepProps<V> {
  context: ClassroomContext;
  /** The same class-local day used to build and send the command. */
  startDate: string;
  /** The step's value from the per-class start draft (kept when switching classes, LES-4). */
  value: V;
  onChange: (update: (v: V) => V) => void;
}

export interface StartStep<V = unknown> {
  key: string;
  module: ContextModule | null;
  order: number;
  title: MessageKey;
  initial: () => V;
  Component: ComponentType<StartStepProps<V>>;
  /**
   * Optional React hook: what this step adds to 'lesson.start' and whether "Begin" may be pressed
   * (e.g. false while the step's data is loading). It is called on every Start Lesson render for every
   * registered step, with `enabled` false when the module is off (then it must contribute nothing),
   * so the number of hook calls never changes. Contributions are merged in step order; `steps`
   * (the inputs of server start steps, S14b) is merged key by key, so two modules never overwrite
   * each other's part.
   */
  useContribution?: (context: ClassroomContext, value: V, enabled: boolean, startDate: string) => { input: StartLessonContribution; ready: boolean };
  /**
   * Optional React hook (S26b, D-190): load what the step's screen shows, while the classroom shows
   * "no lesson" and before Start is pressed, so the step also works after an offline reload (its
   * classroom-safe queries are kept on the device, `lib/offlineClassroom.ts`). Called for every
   * registered step with `enabled` false when the module is off (then it loads nothing). The data the
   * `useContribution` hook reads with the initial value is loaded anyway.
   */
  useWarmup?: (context: ClassroomContext, enabled: boolean) => void;
}

/**
 * Who a piece of End Lesson is for (D-356): `class` = the first part, on the class display, which children
 * see; `teacher` = the second part, behind a neutral cover: records, results, notes, anything private.
 */
export type EndStepAudience = 'class' | 'teacher';
export type EndStepComponent<V> = ComponentType<{
  lesson: LessonState;
  value: V;
  onChange: (v: V) => void;
  /** A fresh attempt to review a stale answer, passed only to the teacher part. */
  reviewAnswers?: number | undefined;
}>;

export interface EndStepUi<V = unknown> {
  /** Same key as the server step (`lesson.endSteps`); the server decides which steps run and in which order. */
  key: string;
  title: MessageKey;
  /** The part `Component` is shown in. A `class` component never renders anything private, not even hidden or as an accessible name. */
  audience: EndStepAudience;
  initial: () => V;
  Component: EndStepComponent<V>;
  /**
   * Only for a `class` step that also asks the teacher something: that half, shown in the teacher part. Both
   * halves share the step's one value. Filling in a lesson later (`LessonStateOverride`) shows only this
   * half, so there it must also offer what the class half does. The server step declares `teacherPart`.
   */
  TeacherPart?: EndStepComponent<V>;
  /**
   * Only for a `class` step: is something of it still to be done with the class? Then the cover does not say the class
   * part is done and points back to it, without naming the step (D-356). A pure read of the lesson state.
   */
  stillOpen?: (state: LessonStateData) => boolean;
}

/** Extra props a module puts on every student card (S6: weekly count, level, + button). */
export interface StudentCardExtras {
  /** A context-scoped image for this board only; the actual avatar is the fallback. */
  replacementPictureUrl?: string;
  weeklyCount?: number;
  level?: 0 | 1 | 2 | 3;
  countLabel?: string;
  periodLabel?: string;
  addLabel?: string;
  onAdd?: () => void;
  notice?: string | null;
  /** Effective attendance for the lesson (attendance module). */
  attendance?: EffectiveAttendance;
  /**
   * S22c (D-177): positive marks (icon + short value + accessible name), e.g. this lesson's
   * achievements or the group number. Unlike the other fields, the marks of every add-on are kept
   * (concatenated in registry order), not replaced. Return none rather than a zero.
   */
  marks?: readonly StudentCardMark[];
  /**
   * S46 (D-242): a number in the card's top-right corner (the Class Points total; absent or null at 0). Drawn over
   * the card, not part of the card's shape: it never moves anything. The add-on keeps the corner free with
   * `reservesCorner`.
   */
  cornerTag?: StudentCardTag | null;
  /**
   * S46 (D-242): a line over the card's counter row for a while (the Class Points "just got" line, D-220): never over
   * the + button, taps pass through, not part of the card's shape. Its `key` restarts it.
   */
  justGot?: StudentCardLine | null;
}

/**
 * A module's contribution to the student grid. `useAddon` is a React hook: it is called on every
 * dashboard render for every registered addon (with `enabled` false when the module is off), so the
 * number of hook calls never changes; it returns null when it has nothing to add.
 */
export interface StudentCardAddon {
  key: string;
  module: ContextModule | null;
  /**
   * `summary` is a short line beside the student heading (visible even with the grid closed);
   * `header` is shown above the grid.
   */
  useAddon: (
    context: ClassroomContext,
    lesson: LessonState,
    enabled: boolean,
  ) => {
    summary?: ReactNode;
    header?: ReactNode;
    /** S46 (D-242): keep every card's top-right corner free for a `cornerTag` while this is true (a class-level fact, not a per-card one). */
    reservesCorner?: boolean;
    cardProps: (studentId: string, fullName: string) => StudentCardExtras;
  } | null;
}

/** Search parameters of a teacher page URL (`/teacher/<path>?a=b`), as strings. */
export type TeacherPageSearch = Readonly<Record<string, string | undefined>>;

/** Where a menu page is listed (S14e3, D-156): the menu's "Today" group, or the Class setup hub. */
export type TeacherPageGroup = 'today' | 'setup';
/** The tab of the Class setup hub a setup page is listed under. */
export type SetupTab = 'classes' | 'lessons' | 'progress';
export const SETUP_TABS: readonly SetupTab[] = ['classes', 'lessons', 'progress'];

/**
 * A teacher-area page: the route `/teacher/<path>` (inside the PIN gate) plus, unless `menu` is
 * false, a tile and nav link in its `group` (S14e3, D-156): "Today" pages are tiles on the teacher
 * menu, setup pages are tiles in the Class setup hub (`/teacher/setup`, one tab per `setupTab`). A
 * sub-page reached from another page (e.g. counter history) sets `menu: false`.
 */
export interface TeacherPage {
  key: string;
  /** Path below /teacher, without slashes (e.g. 'counters'). */
  path: string;
  labelKey: MessageKey;
  Icon: ComponentType;
  /** Menu order (lower first). */
  order: number;
  /** false = route only, no menu tile or nav link. */
  menu?: boolean;
  /** Menu pages: the "Today" group or the Class setup hub (test-enforced for every menu page). */
  group?: TeacherPageGroup;
  /** Setup pages: the hub's tab (test-enforced). */
  setupTab?: SetupTab;
  /**
   * The module the page belongs to (null/absent = core). Its tile and link are hidden while the module
   * is off in every class+subject of the teacher, and the page itself then shows an empty state; the
   * URL keeps working.
   */
  module?: ContextModule | null;
  /**
   * S24 (D-184): an admin media flag the page needs. Its tile and link are left out of the menu while
   * the flag is off (or still loading); the address keeps working and the page explains it.
   */
  media?: MediaModule;
  /**
   * S24 (D-184): a count shown on the page's menu tile and nav link (e.g. pictures to check). A hook,
   * called on every render of the tile; null or 0 shows nothing. Behind the PIN gate like the menu.
   */
  useBadge?: () => number | null;
  /**
   * D-359: a stop of the teacher's guided tour at this page's tile on the teacher menu (`group: 'today'` pages
   * only; the stop is left out while the tile is). The stop's title is `labelKey`. Core stops use the orders
   * 10, 20, 30 and 90; the whole tour has at most 6 stops (test-enforced).
   */
  tour?: { order: number; text: MessageKey };
  Component: ComponentType<{ search: TeacherPageSearch }>;
}

/** Per-class module settings shown under the module's switch on the class settings page. */
/**
 * S16c (D-165): a component mounted once with the lesson board of a class+subject. It must render
 * nothing visible (the one exception is the Class Points step celebration, D-224: a dialog) and send
 * nothing about students. `layoutSource` says where the board's layout came
 * from (null while it loads).
 */
export interface BoardWatcherProps {
  context: ClassroomContext;
  layoutSource: 'default' | 'class' | 'all' | null;
}
export interface BoardWatcher {
  key: string;
  Component: ComponentType<BoardWatcherProps>;
}

/** S16c (D-165): a tab on Admin → Maintenance, after the built-in ones. */
export interface MaintenanceTab {
  key: string;
  order: number;
  label: MessageKey;
  Component: ComponentType;
}

export interface SettingsPanel {
  Component: ComponentType<{ contextId: string }>;
}

export interface ClientModuleManifest {
  /** Folder name under src/client/modules (unique). */
  key: string;
  /** Policy key from `src/shared/modules.ts`, or null for core pieces that are always on. */
  policyKey: PolicyKey | null;
  /** Prefix of the module's i18n keys (`<namespace>.…`), present in en.ts and tr.ts of the staff dictionary (`src/shared/i18n/areas/staff/`, D-182). */
  i18nNamespace: string;
  dashboardSlots?: readonly DashboardSlot[];
  startSteps?: readonly StartStep[];
  endSteps?: readonly EndStepUi[];
  /** S38a (D-226): tabs this module adds to another slot's give screen. */
  giveTabs?: readonly GiveTab[];
  studentCardAddons?: readonly StudentCardAddon[];
  teacherPages?: readonly TeacherPage[];
  settingsPanel?: SettingsPanel;
  /** S16c (D-165): invisible components mounted with the lesson board (they render nothing on it). */
  boardWatchers?: readonly BoardWatcher[];
  /** S16c (D-165): extra read-only tabs on Admin → Maintenance (admin access, behind the PIN gate). */
  maintenanceTabs?: readonly MaintenanceTab[];
  invalidations?: readonly CommandInvalidation[];
}

/** Identity helpers that type-check manifest pieces. */
export const defineClientModule = (m: ClientModuleManifest): ClientModuleManifest => m;
export const endStepUi = <V,>(step: EndStepUi<V>): EndStepUi => step as unknown as EndStepUi;
export const startStep = <V,>(step: StartStep<V>): StartStep => step as unknown as StartStep;
