/**
 * The tour's stops for teachers and administrators (D-359), one short list per role. A module adds a stop to
 * its own "Today" tile with `tour` on the teacher page in its manifest (docs/EXTENDING.md); core names no
 * module here. Keep it short: at most 6 stops each (test-enforced). The order is the
 * one of the quick start guides: a teacher sets the PIN first, an administrator the school year.
 */
import { todayPages } from '../modules/registry.ts';
import { byStopOrder, type TourStop } from './stops.ts';

const TEACHER_CORE: readonly TourStop[] = [
  { key: 'profile', order: 10, title: 'teacher.profile', text: 'tour.teacher.profile' },
  { key: 'setup', order: 20, title: 'teacher.setup', text: 'tour.teacher.setup' },
  { key: 'classroom', order: 30, title: 'teacher.openClassroom', text: 'tour.teacher.classroom' },
  { key: 'help', order: 90, title: 'help.link', text: 'tour.staff.help' },
];

/** The marker of a "Today" tile on the teacher menu. */
export const pageMarker = (pageKey: string) => `page-${pageKey}`;

export const teacherStops = (): TourStop[] =>
  byStopOrder([...TEACHER_CORE, ...todayPages().flatMap((p) => (p.tour ? [{ key: pageMarker(p.key), order: p.tour.order, title: p.labelKey, text: p.tour.text }] : []))]);

export const ADMIN_STOPS: readonly TourStop[] = byStopOrder([
  { key: 'years', order: 5, title: 'admin.years', text: 'tour.admin.years' },
  { key: 'add-class', order: 10, title: 'admin.addClassroom', text: 'tour.admin.classes' },
  { key: 'add-account', order: 20, title: 'admin.addAccount', text: 'tour.admin.accounts' },
  { key: 'assignments', order: 30, title: 'admin.assignments', text: 'tour.admin.assignments' },
  { key: 'import', order: 40, title: 'admin.import', text: 'tour.admin.import' },
  { key: 'help', order: 90, title: 'help.link', text: 'tour.staff.help' },
]);
