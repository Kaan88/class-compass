/**
 * The showcase generator (seed:showcase, S50): what the demo history does only in named demo classes,
 * done in the ODTÜ classes the showcase adds, so every newer feature shows from the first sign-in.
 * It runs in the same history engine (`runHistory`) as the per-module generators, through the same
 * endpoints, services and outbox commands on the backdated clock (docs/EXTENDING.md "Demo history
 * generators"). Fictional data only.
 *
 * - setupSchool: Class Points (S38) and Lesson goals (S28a) switched on in every ODTÜ class+subject by
 *   the teacher's own endpoint; a reward ladder of three steps (a character, a privilege, a second
 *   character); Super Speakers switched on if it is off, one scorer link for the ODTÜ teacher and a
 *   board link only when the school has none (link tokens are never printed or logged).
 * - setup: one badge of the teacher's own per subject; one class shows the End Lesson "Well done!".
 * - duringLesson: children choose their starting characters in the first lesson; in this week's
 *   lessons one child a day arrives late (the register's `late`).
 * - afterLesson: the teacher works through the privileges (one planned at a time, ticked off a lesson
 *   later); those reached in the last lessons are still waiting at the end.
 * - endOfSchoolWeek: the teacher reads her notifications at the end of each past week.
 * - endOfSchoolWeek / finish: Super Speakers points to ODTÜ children every school day, and this week
 *   enough of them, spread over this week's school hours within the scorer limit, to put three ODTÜ
 *   children on the podium (which pushes the demo children off it).
 * - finish (today, before the run's "now"): the student page settings (one class Simple with Listen,
 *   the others Full, tiles reordered in one, the avatar tile off in Mathematics), "by when" days relative
 *   to today (three Soon in each class+subject, some later), a pinned goal on a child's home, and a
 *   quiet bell (only the newest notification of each kind left new, BELL_KEEP).
 * - Warnings (no school hours this week yet, a podium that is not full) go to `warn`, not into the data.
 */
import { and, eq, inArray, isNull, sql } from 'drizzle-orm';
import { weekStartOf, weekStartOfDate } from '../../../domain/counters.ts';
import { addDaysIso } from '../../../shared/byWhen.ts';
import { createAchievement, setAchievementSettings } from '../../../shared/contracts/achievements.ts';
import { classroomCharacterOptions } from '../../../shared/contracts/classPointCharacters.ts';
import { createPointStep, listPrivileges, setPrivilegeState } from '../../../shared/contracts/classPointsSteps.ts';
import { studentUpdateGoal, teacherPinGoal, teacherUpdateGoal } from '../../../shared/contracts/goals.ts';
import { setContextModule as setContextModuleEp, setModulePolicy as setModulePolicyEp } from '../../../shared/contracts/school.ts';
import { setStudentPageSettings } from '../../../shared/contracts/studentPageSettings.ts';
import { markNotificationsRead } from '../../../shared/contracts/notifications.ts';
import { createDisplayLink, createScorerLink } from '../../../shared/contracts/superSpeakers.ts';
import { CONTEXT_MODULES, SCHOOL_MODULES } from '../../../shared/modules.ts';
import type { StudentPageSettings, StudentTile } from '../../../shared/studentPage.ts';
import { displayLinks, goals, notifications, pointEvents } from '../../db/schema.ts';
import type { RequestContext } from '../../lib/context.ts';
import * as achievements from '../../modules/achievements/service.ts';
import { classroomOptions, demoRewardPictures } from '../../modules/classPoints/characters.ts';
import * as steps from '../../modules/classPoints/steps.ts';
import * as goalStudent from '../../modules/goals/student.ts';
import * as goalTeacher from '../../modules/goals/teacher.ts';
import { getClass } from '../../modules/school/policy.ts';
import { isModuleAvailable, isModuleEnabled } from '../../modules/school/modules.ts';
import { markRead } from '../../modules/notifications/service.ts';
import { setContextModule, setModulePolicy } from '../../modules/school/service.ts';
import { setForTeacher, settingsFor } from '../../modules/links/studentPageSettings.ts';
import { buildBoard, createDisplay, createScorer, ensureSettings, getSettings, participants } from '../../modules/superSpeakers/service.ts';
import type { ContextPlan, HistoryGenerator, HistoryRun, LessonRun } from '../history/types.ts';

export const SHOWCASE_KEY = 'showcase';
const KEY = SHOWCASE_KEY;

/**
 * The ladder of every ODTÜ class+subject: a character, a privilege and a second character, low enough
 * that five weeks of points reach some of it (Mathematics has five lessons a week, so its steps are higher).
 */
const LADDER = [
  { threshold: 4, kind: 'character' as const, label: {} },
  { threshold: 8, kind: 'privilege' as const, label: { en: 'Sit next to a friend', tr: 'Bir arkadaşının yanına otur' } },
  { threshold: 14, kind: 'character' as const, label: {} },
];
const ladderOf = (plan: ContextPlan) => LADDER.map((s) => ({ ...s, threshold: plan.subject === 'mathematics' ? Math.round(s.threshold * 1.7) : s.threshold }));

/** The teacher's own badges, one per subject (fictional). */
const OWN_BADGES: Record<string, { name: { en: string; tr: string }; description: { en: string; tr: string }; icon: 'star' | 'puzzle' }> = {
  english: { name: { en: 'Brave speaker', tr: 'Cesur konuşmacı' }, description: { en: 'Spoke English in front of the class.', tr: 'Sınıfın önünde İngilizce konuştu.' }, icon: 'star' },
  mathematics: { name: { en: 'Pattern finder', tr: 'Örüntü bulucu' }, description: { en: 'Found the rule of a number pattern.', tr: 'Bir sayı örüntüsünün kuralını buldu.' }, icon: 'puzzle' },
};

export const SCORER_LABEL = 'ODTÜ puanlayıcı';
export const BOARD_LABEL = 'ODTÜ salon ekranı';

interface Speakers {
  scorer: RequestContext;
  ids: string[];
  keen: string[];
}

interface State {
  /** Per class+subject: the privilege the teacher planned (its row id) and the lesson index she planned it after. */
  planned: Map<string, { reachedId: string; index: number }>;
  /** `${classId}:${date}` days of this week with a late arrival already. */
  late: Set<string>;
  speakers: Speakers | null;
  /** The Super Speakers podium this week (places), for the summary. */
  podium: number;
}
const stateOf = (h: HistoryRun) => h.memo<State>(`${KEY}:state`, () => ({ planned: new Map(), late: new Set(), speakers: null, podium: 0 }));

const contextModuleInBuild = (m: string) => (CONTEXT_MODULES as readonly string[]).includes(m);
const schoolModuleInBuild = (m: string) => (SCHOOL_MODULES as readonly string[]).includes(m);

/** True for a lesson in the week of today (the week the school sees first). */
const thisWeek = (h: HistoryRun, lesson: LessonRun) => lesson.week.weekStart === weekStartOfDate(h.today, getSettings(h.deps.db).weekStartsOn);

function setupSpeakers(h: HistoryRun): void {
  if (!schoolModuleInBuild('superSpeakers') || !h.plans.length) return;
  const db = h.deps.db;
  ensureSettings(db, h.now());
  if (!isModuleAvailable(db, 'superSpeakers')) {
    h.call(setModulePolicyEp, (ctx, i) => setModulePolicy(ctx, i.module, i.availability), h.admin, { module: 'superSpeakers', availability: 'enabled' });
    h.count(KEY, 'Super Speakers switched on');
  }
  const teacher = h.plans[0]!.teacher;
  const link = h.call(createScorerLink, createScorer, h.admin, { label: SCORER_LABEL, locale: 'tr', userId: teacher.id });
  h.count(KEY, 'Super Speakers scorer links');
  if (!db.select({ id: displayLinks.id }).from(displayLinks).where(isNull(displayLinks.revokedAt)).get()) {
    h.call(createDisplayLink, createDisplay, h.admin, { label: BOARD_LABEL });
    h.count(KEY, 'Super Speakers board links');
  }
  const ours = new Set(h.plans.map((p) => p.cls.id));
  // Only children of a participating class can get points (an administrator may have chosen classes).
  const ids = participants(db, h.now()).filter((p) => ours.has(p.cls.id)).map((p) => p.student.id);
  const scorer: RequestContext = {
    ...h.admin,
    user: null,
    session: null,
    scorer: { scorerLinkId: link.id, userId: link.userId, label: link.label, locale: link.locale },
    actor: { type: 'scorer', id: link.id },
  };
  stateOf(h).speakers = { scorer, ids, keen: h.shuffle(ids).slice(0, 3) };
}

/** One point at `at`. The scorer link's own limit (D-129) is respected, never forced: a refused point is counted, not given. */
function award(h: HistoryRun, s: Speakers, studentId: string, at: number): boolean {
  h.setTime(at);
  const r = h.command(s.scorer, 'points.award', { studentId }, ['SCORER_RATE_LIMIT']);
  h.count(KEY, r.ok ? 'Super Speakers points' : 'Super Speakers points left out (scorer limit)');
  return r.ok;
}

const instants = (h: HistoryRun, n: number, from: number, to: number) => Array.from({ length: n }, () => from + Math.floor(h.rand() * (to - from))).sort((a, b) => a - b);

/**
 * The teacher works through the privileges: after each lesson she ticks off the one she planned earlier
 * and plans the next waiting one for the lesson's day. Children who reached theirs in the last lessons
 * are still waiting at the end, with one planned.
 */
function planPrivilege(h: HistoryRun, lesson: LessonRun): void {
  const plan = lesson.plan;
  const s = stateOf(h);
  const id = plan.context.id;
  if (!isModuleEnabled(h.deps.db, id, 'classPoints')) return;
  const list = () => h.call(listPrivileges, (ctx, input) => steps.listPrivileges(ctx, input.contextId), plan.ctx, { contextId: id }).items;
  const planned = s.planned.get(id);
  if (planned && lesson.index > planned.index) {
    s.planned.delete(id);
    if (list().some((i) => i.reachedId === planned.reachedId && i.state === 'planned')) {
      h.call(setPrivilegeState, (ctx, input) => steps.setPrivilegeState(ctx, input), plan.ctx, { reachedId: planned.reachedId, state: 'done', date: lesson.date });
      h.count(KEY, 'privileges done');
    }
  }
  if (s.planned.has(id) || !h.chance(0.5)) return;
  const owed = list().find((i) => i.state === 'owed');
  if (!owed) return;
  h.call(setPrivilegeState, (ctx, input) => steps.setPrivilegeState(ctx, input), plan.ctx, { reachedId: owed.reachedId, state: 'planned', date: lesson.date });
  s.planned.set(id, { reachedId: owed.reachedId, index: lesson.index });
  h.count(KEY, 'privileges planned');
}

/**
 * The privileges list shows all three states: when a short history left none done, the teacher ticks off
 * the oldest waiting one (on the last history day); then she plans one waiting privilege for today, when
 * at least two are waiting, so some stay waiting.
 */
function privilegesToday(h: HistoryRun): void {
  const lists = h.plans
    .filter((plan) => isModuleEnabled(h.deps.db, plan.context.id, 'classPoints'))
    .map((plan) => ({ plan, items: () => h.call(listPrivileges, (ctx, input) => steps.listPrivileges(ctx, input.contextId), plan.ctx, { contextId: plan.context.id }).items }));
  const set = (plan: ContextPlan, reachedId: string, state: 'planned' | 'done', date: string) =>
    h.call(setPrivilegeState, (ctx, input) => steps.setPrivilegeState(ctx, input), plan.ctx, { reachedId, state, date });
  h.setTime(h.realNow - 40 * 60_000);
  if (!lists.some((l) => l.items().some((i) => i.state === 'done'))) {
    const l = lists.find((x) => x.items().filter((i) => i.state === 'owed').length >= 2);
    if (l) {
      set(l.plan, l.items().find((i) => i.state === 'owed')!.reachedId, 'done', h.to);
      h.count(KEY, 'privileges done');
    }
  }
  if (lists.some((l) => l.items().some((i) => i.state === 'planned'))) return;
  const owed = lists.reduce((n, x) => n + x.items().filter((i) => i.state === 'owed').length, 0);
  const l = lists.find((x) => x.items().some((i) => i.state === 'owed'));
  if (!l || owed < 2) return;
  h.setTime(h.realNow - 30 * 60_000);
  set(l.plan, l.items().find((i) => i.state === 'owed')!.reachedId, 'planned', h.today);
  h.count(KEY, 'privileges planned');
}

/** The student page of each class+subject (S47): the layout follows the class (grade 1–2 Simple), with a change or two. */
function studentPages(h: HistoryRun): void {
  for (const plan of h.plans) {
    const cls = getClass(h.deps.db, plan.cls.id);
    const before = settingsFor(h.deps.db, cls, plan.context.subjectId);
    let next: StudentPageSettings | null = null;
    if (before.layout === 'simple') {
      // Simple with Listen; "Write it" as a way too, so Show my work is there before the school's photo and voice switches are on.
      next = { ...before, listen: true, ways: { ...before.ways, text: true } };
    } else if (plan.subject === 'mathematics') {
      // The avatar is the same in every subject: one tile for it is enough (on the English page).
      next = { ...before, full: { ...before.full, on: { ...before.full.on, avatar: false } } };
    } else if (plan.cls.grade !== null && plan.cls.grade >= 4) {
      // Older children: their points and homework right after My goals.
      const first: StudentTile[] = ['points', 'homework'];
      next = { ...before, full: { ...before.full, order: [...first, ...before.full.order.filter((t) => !first.includes(t))] } };
    }
    if (!next) continue;
    h.call(setStudentPageSettings, setForTeacher, plan.ctx, { contextId: plan.context.id, settings: next });
    h.count(KEY, 'student page settings changed');
  }
}

/**
 * "By when" days (S48) relative to today: in each class+subject three open goals are due Soon (in one to
 * three days, so the teacher's reminders come), a few more later; a past day left by the history moves
 * later. A child sets the day of her own goal; the teacher the day of a goal she wrote. One child's open
 * goal is pinned to her home (S47). The first child (by name) of every class gets the pin, so the
 * walkthrough knows whom to open.
 */
function byWhenAndPins(h: HistoryRun): void {
  const db = h.deps.db;
  const later = [7, 10, 14, 21, 28];
  for (const plan of h.plans.filter((p) => p.primaryForSubject)) {
    const order = new Map(plan.students.map((s, i) => [s.id, i]));
    const open = db
      .select()
      .from(goals)
      .where(and(eq(goals.subjectId, plan.context.subjectId), inArray(goals.studentId, [...order.keys()]), eq(goals.status, 'active'), isNull(goals.deletedAt), isNull(goals.hiddenAt)))
      .all()
      .sort((a, b) => order.get(a.studentId)! - order.get(b.studentId)! || a.createdAt - b.createdAt || a.id.localeCompare(b.id));
    const seen = new Set<string>();
    let soon = 0;
    let more = 0;
    for (const g of open) {
      // One by-when goal per child, Soon for the first three children with an open goal, later for a few more.
      let day: string | null = null;
      if (!seen.has(g.studentId) && soon < 3) day = addDaysIso(h.today, ++soon);
      else if (!seen.has(g.studentId) && more < later.length) day = addDaysIso(h.today, later[more++]!);
      // A day the demo history left in the past or (since S49, D-301, days count from today) within Soon moves later, so
      // exactly three children per class+subject are Soon.
      else if (g.reviewOn !== null && g.reviewOn <= addDaysIso(h.today, 3)) day = addDaysIso(h.today, later[(more + g.id.length) % later.length]!);
      if (day === null) continue;
      seen.add(g.studentId);
      h.setTime(h.realNow - h.int(10, 50) * 60_000);
      if (g.authorType === 'student') h.call(studentUpdateGoal, goalStudent.updateGoal, h.student(g.studentId), { goalId: g.id, reviewOn: day });
      else h.call(teacherUpdateGoal, goalTeacher.updateGoal, plan.ctx, { goalId: g.id, reviewOn: day });
      h.count(KEY, day <= addDaysIso(h.today, 3) ? '"by when" days soon' : '"by when" days later');
    }
    const first = plan.students.find((s) => open.some((g) => g.studentId === s.id));
    const goal = first && open.find((g) => g.studentId === first.id);
    if (first && goal) {
      h.setTime(h.realNow - 5 * 60_000);
      h.call(teacherPinGoal, goalTeacher.pinGoal, plan.ctx, { contextId: plan.context.id, studentId: first.id, goalId: goal.id });
      h.count(KEY, 'goals pinned to a home');
    }
  }
}

/**
 * `n` instants spread evenly over the windows (each [from, to], ascending), as if over one line of their
 * total length, so no ten minutes hold more than their share.
 */
function spread(windows: ReadonlyArray<readonly [number, number]>, n: number): number[] {
  const total = windows.reduce((t, [a, b]) => t + (b - a), 0);
  const out: number[] = [];
  for (let i = 0; i < n; i++) {
    let pos = ((i + 0.5) / n) * total;
    for (const [a, b] of windows) {
      if (pos <= b - a) {
        out.push(a + Math.floor(pos));
        break;
      }
      pos -= b - a;
    }
  }
  return out;
}

/** At most this many extra points make the ODTÜ podium (the rest of the school keeps its week). */
const MAX_PODIUM_EXTRA = 60;

/**
 * This week's Super Speakers points: a few for ODTÜ children, then enough for three of them to be first,
 * second and third. All of them are spread over this week's school hours before the run (this week's
 * past school days and earlier today, up to an hour ago), at most half the scorer link's limit in any
 * window of its length, and never more than MAX_PODIUM_EXTRA extra points; a point the limit still
 * refuses is left out; the extra points are dealt round-robin among the three. Says so when the week has
 * no school hours yet, no ODTÜ class takes part, the podium is not full, or it is not those three.
 */
function speakersThisWeek(h: HistoryRun, warn: (message: string) => void): void {
  const s = stateOf(h).speakers;
  if (!s) return;
  if (!s.ids.length) {
    warn('Super Speakers takes part only in classes the administrator chose, and no ODTÜ class is among them: the ODTÜ children have no Super Speakers points. Add the ODTÜ classes in Admin → Super Speakers if they should take part.');
    return;
  }
  const db = h.deps.db;
  const settings = getSettings(db);
  const weekStart = weekStartOf(h.realNow, h.tz, settings.weekStartsOn);
  const latest = h.realNow - 60 * 60_000;
  const windows: Array<readonly [number, number]> = h.weeks
    .flatMap((w) => w.days)
    .filter((d) => d >= weekStart && d < h.today)
    .map((d) => [h.at(d, '08:35'), h.at(d, '15:30')] as const);
  if (h.schoolDay(h.today) && h.at(h.today, '08:35') < latest) windows.push([h.at(h.today, '08:30'), Math.min(latest, h.at(h.today, '15:30'))]);
  const usable = windows.filter(([a, b]) => b - a >= 60_000);
  if (!usable.length) {
    warn('This week has no school hours before the run yet (Monday before about 09:35, or a holiday): this week\'s Super Speakers board stays empty. Run seed:showcase later in the week for a podium.');
    return;
  }
  const windowMs = settings.rateLimitWindowMinutes * 60_000;
  const length = usable.reduce((t, [a, b]) => t + (b - a), 0);
  const capacity = Math.max(1, Math.floor((length / windowMs) * Math.max(1, Math.floor(settings.rateLimitMax / 2))));
  const plain = Array.from({ length: Math.min(capacity, h.int(6, 10)) }, () => h.pick(s.ids));
  const totals = new Map(
    db
      .select({ id: pointEvents.studentId, n: sql<number>`count(*)` })
      .from(pointEvents)
      .where(and(eq(pointEvents.weekStart, weekStart), isNull(pointEvents.voidedAt)))
      .groupBy(pointEvents.studentId)
      .all()
      .map((r) => [r.id, r.n]),
  );
  for (const id of plain) totals.set(id, (totals.get(id) ?? 0) + 1);
  const top = Math.max(0, ...[...totals].filter(([id]) => !s.keen.includes(id)).map(([, n]) => n));
  // Dealt round-robin, so a cap cut shares the points among the three instead of filling the first one only.
  const need = s.keen.map((id, i) => Math.max(0, top + 3 - i - (totals.get(id) ?? 0)));
  let budget = Math.max(0, Math.min(MAX_PODIUM_EXTRA, capacity - plain.length));
  const extra: string[] = [];
  while (budget > 0 && need.some((n) => n > 0)) {
    for (const [i, id] of s.keen.entries()) {
      if (budget > 0 && need[i]! > 0) {
        extra.push(id);
        need[i]!--;
        budget--;
      }
    }
  }
  const who = h.shuffle([...plain, ...extra]);
  spread(usable, who.length).forEach((at, i) => award(h, s, who[i]!, at));
  h.setTime(latest);
  const board = buildBoard(db, h.now());
  stateOf(h).podium = board.places.length;
  h.count(KEY, 'podium places this week', board.places.length);
  const onPodium = new Set(board.places.flatMap((p) => p.students.map((x) => x.id)));
  if (board.places.length < 3) warn(`This week's Super Speakers podium has ${board.places.length} of 3 places (few school hours before the run, or the scorer limit).`);
  else if (onPodium.size !== s.keen.length || !s.keen.every((id) => onPodium.has(id))) {
    warn("This week's Super Speakers podium is not the three chosen ODTÜ children only (other children have many points this week, or the scorer limit cut the extra points).");
  }
}

/** Notifications the teacher keeps new in her bell: the newest of each kind, about ten in all (the due-soon reminders come on top). */
export const BELL_KEEP = 10;

/**
 * The bell at the first sign-in: the teacher has read everything except the newest notification of each
 * kind (then the next newest, up to BELL_KEEP), through her own "mark read" endpoint. A whole week of
 * automatic badges and goal notices unread would open the bell at "99+".
 */
function quietBell(h: HistoryRun): void {
  const ctx = h.plans[0]?.ctx;
  if (!ctx?.user) return;
  const unread = h.deps.db
    .select({ id: notifications.id, category: notifications.category, updatedAt: notifications.updatedAt })
    .from(notifications)
    .where(and(eq(notifications.userId, ctx.user.id), isNull(notifications.readAt)))
    .all()
    .sort((a, b) => b.updatedAt - a.updatedAt || b.id.localeCompare(a.id));
  const keep = new Set<string>();
  const kinds = new Set<string>();
  for (const n of unread) {
    if (keep.size >= BELL_KEEP || kinds.has(n.category)) continue;
    kinds.add(n.category);
    keep.add(n.id);
  }
  for (const n of unread) if (keep.size < BELL_KEEP) keep.add(n.id);
  const read = unread.filter((n) => !keep.has(n.id)).map((n) => n.id);
  h.setTime(h.realNow - 2 * 60_000);
  for (let i = 0; i < read.length; i += 500) h.call(markNotificationsRead, markRead, ctx, { ids: read.slice(i, i + 500) });
  h.count(KEY, 'notifications left new in the bell', keep.size);
}

/** The showcase generator; `warn` collects what the run could not show (printed by the CLI). */
export const makeShowcaseGenerator = (warn: (message: string) => void): HistoryGenerator => ({
  key: KEY,
  module: null,
  setupSchool(h) {
    for (const plan of h.plans) {
      for (const module of ['classPoints', 'lessonGoals'] as const) {
        if (!contextModuleInBuild(module) || isModuleEnabled(h.deps.db, plan.context.id, module)) continue;
        h.attempt(() => h.call(setContextModuleEp, setContextModule, plan.ctx, { contextId: plan.context.id, module, enabled: true }));
        if (isModuleEnabled(h.deps.db, plan.context.id, module)) h.count(KEY, `${module} switched on`);
      }
      if (!isModuleEnabled(h.deps.db, plan.context.id, 'classPoints')) continue;
      // S51: the character steps open the stages of a built-in staged character in order (none left: no character step).
      const stages = demoRewardPictures(plan.ctx);
      if (!stages.length) warn(`${plan.cls.name}: the demo character's stages were archived or removed, so the ladder has no character step`);
      let characterSteps = 0;
      for (const step of ladderOf(plan)) {
        if (step.kind === 'character' && !stages.length) continue;
        const pictureIds = step.kind === 'character' ? [stages[Math.min(characterSteps++, stages.length - 1)]!] : undefined;
        h.call(createPointStep, (ctx, input) => steps.createStep(ctx, input), plan.ctx, { contextId: plan.context.id, ...step, ...(pictureIds ? { pictureIds } : {}) });
        h.count(KEY, 'reward steps');
      }
    }
    setupSpeakers(h);
  },
  setup(h, plan) {
    if (!isModuleEnabled(h.deps.db, plan.context.id, 'achievements')) return;
    const done = h.memo(`${KEY}:badges`, () => new Set<string>());
    const badge = OWN_BADGES[plan.subject];
    if (badge && !done.has(plan.subject)) {
      done.add(plan.subject);
      h.call(createAchievement, achievements.createDef, plan.ctx, { contextId: plan.context.id, ...badge, tier: 'none', kind: 'manual' });
      h.count(KEY, 'badges of the teacher’s own');
    }
    const wellDone = h.memo(`${KEY}:wellDone`, () => ({ set: false }));
    if (!wellDone.set && plan.subject === 'english' && plan.cls.studentPageStartLayout === 'full') {
      wellDone.set = true;
      h.call(setAchievementSettings, achievements.setSettings, plan.ctx, { contextId: plan.context.id, announce: 'endOfLesson' });
    }
  },
  duringLesson(h, lesson) {
    const plan = lesson.plan;
    const ref = { contextId: plan.context.id, lessonId: lesson.lessonId };
    const here = h.present(lesson);
    if (lesson.index === 0 && here.length && isModuleEnabled(h.deps.db, plan.context.id, 'classPoints')) {
      h.during(lesson, 0.12);
      const { options } = h.call(classroomCharacterOptions, classroomOptions, plan.ctx, { ...ref, studentId: here[0]! });
      // Most children pick a starting character on the board; the rest keep their avatar.
      for (const [i, studentId] of here.slice(0, Math.ceil(here.length * 0.7)).entries()) {
        h.command(plan.ctx, 'classPoints.chooseCharacter', { ...ref, studentId, pictureId: options[i % options.length]!.id });
        h.count(KEY, 'starting characters chosen');
      }
    }
    const s = stateOf(h);
    const day = `${plan.cls.id}:${lesson.date}`;
    if (thisWeek(h, lesson) && !s.late.has(day) && here.length > 2 && isModuleEnabled(h.deps.db, plan.context.id, 'attendance')) {
      s.late.add(day);
      h.during(lesson, 0.08);
      h.command(plan.ctx, 'attendance.setDaily', { ...ref, studentId: h.pick(here.slice(1)), status: 'late' });
      h.count(KEY, 'late arrivals this week');
    }
  },
  afterLesson(h, lesson) {
    planPrivilege(h, lesson);
  },
  endOfSchoolWeek(h, week) {
    // The teacher reads her notifications at the end of each past week; this week's stay new in the bell.
    if (!week.last && h.plans.length) {
      h.setTime(h.at(week.days[week.days.length - 1]!, '17:30'));
      h.call(markNotificationsRead, markRead, h.plans[0]!.ctx, { all: true });
    }
    const s = stateOf(h).speakers;
    if (!s || !s.ids.length) return;
    for (const day of week.days) for (const at of instants(h, h.int(3, 7), h.at(day, '08:35'), h.at(day, '15:30'))) award(h, s, h.pick(s.ids), at);
  },
  finish(h) {
    if (!h.weeks.flatMap((w) => w.days).some((d) => d >= weekStartOfDate(h.today, getSettings(h.deps.db).weekStartsOn))) {
      warn('This week has no past school day yet: this week\'s lessons, late arrivals and gives start with the first lesson the school gives.');
    }
    speakersThisWeek(h, warn);
    privilegesToday(h);
    studentPages(h);
    byWhenAndPins(h);
    quietBell(h);
  },
});
