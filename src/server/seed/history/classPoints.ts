/**
 * Class Points history (module 'classPoints', S38a, D-219, D-220). Class Points is opt-in per
 * class+subject (catalogue `contextDefault: 'off'`), so this generator first switches it on, through the
 * teacher's own endpoint (audited), in 3-A English (the English teacher's class). Its starter rules are
 * written by the module itself the first time the teacher area or the classroom asks for them.
 *
 * In most lessons of that class the teacher gives plus points to one to three children, now and then
 * "Great idea" to everyone in the room, and about one lesson in four a minus point to one child
 * (given in class through the outbox command, no sound, no animation). One give is taken back with Undo
 * right away (a mis-tap), and one child's points are reset from the teacher area late in the history.
 * In the first lesson, a few children pick different original starting characters on the board.
 * Fictional children only; every number comes from the deterministic generator.
 */
import { classPointsOverview, listPointRules, resetPoints } from '../../../shared/contracts/classPoints.ts';
import { classroomCharacterOptions } from '../../../shared/contracts/classPointCharacters.ts';
import { setContextModule as setContextModuleEp } from '../../../shared/contracts/school.ts';
import * as svc from '../../modules/classPoints/service.ts';
import { classroomOptions } from '../../modules/classPoints/characters.ts';
import { setContextModule } from '../../modules/school/service.ts';
import type { ContextPlan, HistoryGenerator, HistoryRun, LessonRun } from './types.ts';

const KEY = 'classPoints';
const isDemoClass = (plan: ContextPlan) => plan.cls.name === '3-A' && plan.subject === 'english' && plan.teacher.login === 'english';

interface State {
  undone: boolean;
  reset: boolean;
}
const stateOf = (h: HistoryRun) => h.memo<State>(`${KEY}:state`, () => ({ undone: false, reset: false }));

/** The context's active rules: plus and minus ids, read through the teacher endpoint (which writes the starter set once). */
function rulesOf(h: HistoryRun, plan: ContextPlan) {
  const { rules } = h.call(listPointRules, (ctx, input) => svc.listRules(ctx, input.contextId), plan.ctx, { contextId: plan.context.id });
  return { plus: rules.filter((r) => !r.archived && r.value > 0), minus: rules.filter((r) => !r.archived && r.value < 0) };
}

export const classPointsGenerator: HistoryGenerator = {
  key: KEY,
  module: 'classPoints',
  setupSchool(h) {
    for (const plan of h.plans) {
      if (!isDemoClass(plan)) continue;
      h.call(setContextModuleEp, setContextModule, plan.ctx, { contextId: plan.context.id, module: 'classPoints', enabled: true });
      h.count(KEY, 'class+subjects switched on');
    }
  },
  duringLesson(h, lesson: LessonRun) {
    const plan = lesson.plan;
    const here = h.present(lesson);
    const ref = { contextId: plan.context.id, lessonId: lesson.lessonId };
    if (lesson.index === 0 && isDemoClass(plan) && here.length) {
      h.during(lesson, 0.12);
      const { options } = h.call(classroomCharacterOptions, classroomOptions, plan.ctx, { ...ref, studentId: here[0]! });
      for (const [i, studentId] of here.slice(0, options.length).entries()) {
        h.command(plan.ctx, 'classPoints.chooseCharacter', { ...ref, studentId, pictureId: options[i]!.id });
        h.count(KEY, 'starting characters chosen');
      }
    }
    if (here.length < 3 || !h.chance(0.8)) return;
    const { plus, minus } = rulesOf(h, plan);
    if (!plus.length) return;
    const give = (ruleId: string, studentIds: string[]) => h.command(plan.ctx, 'classPoints.give', { ...ref, ruleId, studentIds });

    const ones = plus.filter((r) => r.value === 1);
    const steps = h.int(2, 4);
    for (let i = 0; i < steps; i++) {
      h.during(lesson, 0.2 + 0.1 * i);
      give(h.pick(ones).id, h.shuffle(here).slice(0, h.int(1, 3)));
      h.count(KEY, 'plus gives');
    }
    if (minus.length && h.chance(0.25)) {
      h.during(lesson, 0.6);
      give(h.pick(minus).id, [h.pick(here)]);
      h.count(KEY, 'minus gives');
    }
    const great = plus.find((r) => r.value > 1);
    if (great && h.chance(0.15)) {
      h.during(lesson, 0.7);
      give(great.id, here);
      h.count(KEY, 'gives to everyone in the room');
    }
    const s = stateOf(h);
    if (!s.undone && lesson.index >= 2) {
      // A mis-tap, taken back at once.
      h.during(lesson, 0.85);
      const wrong = give(h.pick(plus).id, [h.pick(here)]);
      if (wrong.ok) {
        h.during(lesson, 0.86);
        h.command(plan.ctx, 'classPoints.undo', { ...ref, batchId: wrong.result.batchId });
        s.undone = true;
        h.count(KEY, 'gives taken back with Undo');
      }
    }
  },
  afterLesson(h, lesson) {
    const plan = lesson.plan;
    const s = stateOf(h);
    // Late in the history one child starts again from 0 (a new term for her), from the teacher area.
    if (s.reset || !isDemoClass(plan) || lesson.index < Math.floor(plan.lessonDates.length * 0.7)) return;
    const { students } = h.call(classPointsOverview, (ctx, input) => svc.overview(ctx, input.contextId), plan.ctx, { contextId: plan.context.id });
    const child = students.find((x) => x.total >= 2);
    if (!child) return;
    h.call(resetPoints, (ctx, input) => svc.reset(ctx, input), plan.ctx, { contextId: plan.context.id, studentId: child.id });
    s.reset = true;
    h.count(KEY, 'children reset');
  },
};
