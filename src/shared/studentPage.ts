/**
 * Student page layouts and tiles (S47, D-260 to D-265). Plain constants, Zod schemas and one pure
 * function, shared by the server (settings, the page, every write check) and the client (the teacher
 * panel and the student page). Safe for the student bundle: no teacher code, no server code.
 *
 * - A class+subject has one setting row (D-260); no row means the defaults below, computed on read.
 * - `effectivePage` is the only place that decides what a child gets: tiles on and available (the
 *   module is on), in the teacher's order, Simple capped at six tiles counting My goals (D-262).
 * - My goals is implicit: always on, always first (drawn as the goal card on home).
 */
import { z } from 'zod';

export const STUDENT_LAYOUTS = ['simple', 'full'] as const;
export type StudentLayout = (typeof STUDENT_LAYOUTS)[number];

/** The tiles a teacher can order and switch, by the client screen names (`src/client/student/nav.ts`). */
export const STUDENT_TILES = ['newGoal', 'howIsItGoing', 'showMyWork', 'points', 'achievements', 'homework', 'avatar'] as const;
export type StudentTile = (typeof STUDENT_TILES)[number];

/** Simple shows at most six tiles, counting My goals; Simple's New goal is an option inside My goals, not a tile. */
export const SIMPLE_MAX_TILES = 6;

/** The ways to show work a teacher can offer in Simple (the school's media switches still apply). */
export const SIMPLE_WAYS = ['camera', 'voice', 'text', 'video'] as const;
export type SimpleWay = (typeof SIMPLE_WAYS)[number];

/** The confidence values a face count offers: three faces are saved as 1, 3 and 5, so reports keep one scale (D-263). */
export const FACE_VALUES = { 3: [1, 3, 5], 5: [1, 2, 3, 4, 5] } as const;
export type FaceCount = keyof typeof FACE_VALUES;

/** The module a tile needs on in the class+subject (avatar is a core feature: always available). */
export const TILE_MODULE: Record<StudentTile, 'goals' | 'classPoints' | 'achievements' | 'homework' | null> = {
  newGoal: 'goals',
  howIsItGoing: 'goals',
  showMyWork: 'goals',
  points: 'classPoints',
  achievements: 'achievements',
  homework: 'homework',
  avatar: null,
};

/** The tile that shows a student page section (`studentPage` manifest key); My goals (`goals`) is always on. */
export const SECTION_TILE: Readonly<Record<string, StudentTile>> = { classPoints: 'points', achievements: 'achievements', homework: 'homework' };

const tileFlags = z.object({
  newGoal: z.boolean(),
  howIsItGoing: z.boolean(),
  showMyWork: z.boolean(),
  points: z.boolean(),
  achievements: z.boolean(),
  homework: z.boolean(),
  avatar: z.boolean(),
});
export type TileFlags = z.infer<typeof tileFlags>;

const isPermutation = (order: readonly string[]) => order.length === STUDENT_TILES.length && STUDENT_TILES.every((k) => order.includes(k));

/** One layout's tiles: every tile once, in the teacher's order, each on or off. */
export const TileSet = z.object({
  order: z.array(z.enum(STUDENT_TILES)).refine(isPermutation, 'Every tile exactly once'),
  on: tileFlags,
});
export type TileSet = z.infer<typeof TileSet>;

export const StudentPageSettings = z.object({
  layout: z.enum(STUDENT_LAYOUTS),
  /** In Simple the place of `newGoal` is ignored and its switch is "Children can add a goal". */
  simple: TileSet,
  full: TileSet,
  /** Simple only: three or five faces in How is it going? */
  faces: z.union([z.literal(3), z.literal(5)]),
  /** Simple only: "Also in their own words" under "Children can add a goal". */
  ownGoal: z.boolean(),
  /** Simple only: the ways to show work offered. */
  ways: z.object({ camera: z.boolean(), voice: z.boolean(), text: z.boolean(), video: z.boolean() }),
  /** Both layouts: the Listen button (the device's voice). */
  listen: z.boolean(),
});
export type StudentPageSettings = z.infer<typeof StudentPageSettings>;

/** What one subject's page offers a child, computed by `effectivePage` and sent with the page. */
export const StudentPageView = z.object({
  layout: z.enum(STUDENT_LAYOUTS),
  /** Tiles on home, in order, on and available only; Simple never holds `newGoal` here. */
  tiles: z.array(z.enum(STUDENT_TILES)),
  /** The child may add a goal (Full: the New goal tile; Simple: the button inside My goals). */
  newGoal: z.boolean(),
  /** The child may write a goal in their own words (always with New goal in Full). */
  ownGoal: z.boolean(),
  faces: z.union([z.literal(3), z.literal(5)]),
  /** Simple: the ways offered (the teacher's choice the school allows); null in Full = every way the school allows. */
  ways: z.array(z.enum(SIMPLE_WAYS)).nullable(),
  listen: z.boolean(),
});
export type StudentPageView = z.infer<typeof StudentPageView>;

const allOn = (): TileFlags => ({ newGoal: true, howIsItGoing: true, showMyWork: true, points: true, achievements: true, homework: true, avatar: true });

/** Today's tile order (the page before S47), with the avatar tile last as it always was. */
export const FULL_DEFAULT_ORDER: readonly StudentTile[] = ['newGoal', 'howIsItGoing', 'showMyWork', 'points', 'achievements', 'homework', 'avatar'];
export const SIMPLE_DEFAULT_ORDER: readonly StudentTile[] = ['howIsItGoing', 'showMyWork', 'points', 'achievements', 'avatar', 'homework', 'newGoal'];

/** The settings of a class+subject nobody has changed (D-260): the layout is the class's start layout (D-261). */
export function defaultStudentPageSettings(layout: StudentLayout): StudentPageSettings {
  return {
    layout,
    simple: { order: [...SIMPLE_DEFAULT_ORDER], on: { ...allOn(), homework: false } },
    full: { order: [...FULL_DEFAULT_ORDER], on: allOn() },
    faces: 3,
    ownGoal: true,
    ways: { camera: true, voice: true, text: false, video: false },
    listen: true,
  };
}

/** The layout a new class starts with (D-261): Simple for grades 1 and 2, Full otherwise (no grade, grade 0, grade 3 and up). */
export const startLayoutForGrade = (grade: number | null | undefined): StudentLayout => (grade === 1 || grade === 2 ? 'simple' : 'full');

/** What is available to the child: a tile's module on in the class+subject, and the school's media switches. */
export interface PageAvailability {
  modules: { goals: boolean; classPoints: boolean; achievements: boolean; homework: boolean };
  media: { photos: boolean; audio: boolean; video: boolean };
}

export const tileAvailable = (tile: StudentTile, a: PageAvailability): boolean => {
  const m = TILE_MODULE[tile];
  return m === null || a.modules[m];
};

const WAY_MEDIA: Record<SimpleWay, keyof PageAvailability['media'] | null> = { camera: 'photos', voice: 'audio', text: null, video: 'video' };
export const wayAllowedBySchool = (way: SimpleWay, media: PageAvailability['media']): boolean => {
  const m = WAY_MEDIA[way];
  return m === null || media[m];
};

/** Simple's ways to show work that the teacher offers and the school allows, in order. */
export const simpleWaysOn = (settings: Pick<StudentPageSettings, 'ways'>, a: PageAvailability): SimpleWay[] => SIMPLE_WAYS.filter((w) => settings.ways[w] && wayAllowedBySchool(w, a.media));

/**
 * Simple tiles that are on and available, in order (without newGoal): what counts toward the cap.
 * Show my work counts as off while no way to show work is offered and allowed (S47 review): its screen
 * would only say there is no way, so the child does not get the tile (nor Add my work on a goal).
 */
export function simpleTilesOn(settings: Pick<StudentPageSettings, 'simple' | 'ways'>, a: PageAvailability): StudentTile[] {
  const noWay = simpleWaysOn(settings, a).length === 0;
  return settings.simple.order.filter((k) => k !== 'newGoal' && settings.simple.on[k] && tileAvailable(k, a) && !(k === 'showMyWork' && noWay));
}

/**
 * The Simple cap refuses a save only when it brings a tile into Simple's count while the count is over
 * six with My goals (D-262, S47 review). A page that a module switched on later pushed over the cap
 * (`effectivePage` serves the first five) can still be saved: Listen, the Full tiles, the layout, a
 * tile switched off. Refusing those left a teacher in Full with no way to save anything.
 */
export function simpleCapRefuses(before: Pick<StudentPageSettings, 'simple' | 'ways'>, next: Pick<StudentPageSettings, 'simple' | 'ways'>, a: PageAvailability): boolean {
  const now = simpleTilesOn(next, a);
  if (now.length <= SIMPLE_MAX_TILES - 1) return false;
  const was = simpleTilesOn(before, a);
  return now.some((k) => !was.includes(k));
}

/**
 * The one function that decides a subject's page (D-262). The page, the client and every server write
 * check use it, so they cannot disagree. A Simple page that a module switched on later pushed over the
 * cap serves the first five tiles after My goals; the rest count as off.
 */
export function effectivePage(settings: StudentPageSettings, a: PageAvailability): StudentPageView {
  if (settings.layout === 'full') {
    const tiles = settings.full.order.filter((k) => settings.full.on[k] && tileAvailable(k, a));
    return { layout: 'full', tiles, newGoal: tiles.includes('newGoal'), ownGoal: tiles.includes('newGoal'), faces: 5, ways: null, listen: settings.listen };
  }
  const tiles = simpleTilesOn(settings, a).slice(0, SIMPLE_MAX_TILES - 1);
  const newGoal = settings.simple.on.newGoal && a.modules.goals;
  return {
    layout: 'simple',
    tiles,
    newGoal,
    ownGoal: newGoal && settings.ownGoal,
    faces: settings.faces,
    ways: simpleWaysOn(settings, a),
    listen: settings.listen,
  };
}

/**
 * The child may change the words of a goal they have (S47 review, D-262): in Simple only while "Also in
 * their own words" is on, or a ready goal would become free text; in Full always, as before S47 (New
 * goal switched off stops new goals, not rewording one the child already has).
 */
export const mayRewordGoal = (view: Pick<StudentPageView, 'layout' | 'ownGoal'>): boolean => view.layout === 'full' || view.ownGoal;

/** Every tile on and today's order: the page a child gets when no view is sent (older fixtures, D-260). */
export const FULL_VIEW: StudentPageView = { layout: 'full', tiles: [...FULL_DEFAULT_ORDER], newGoal: true, ownGoal: true, faces: 5, ways: null, listen: true };
