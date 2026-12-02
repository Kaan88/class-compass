import type { FastifyInstance } from 'fastify';
import * as C from '../../../shared/contracts/classPoints.ts';
import * as S from '../../../shared/contracts/classPointsSteps.ts';
import * as ST from '../../../shared/contracts/classPointsStudent.ts';
import type { AppDeps } from '../../lib/context.ts';
import { route } from '../../lib/http.ts';
import type { LessonStateContributor } from '../lessons/service.ts';
import { onClassLanguageChanged, onContextModuleEnabled } from '../school/service.ts';
import { registerCharacterRoutes } from './characterRoutes.ts';
import * as svc from './service.ts';
import * as steps from './steps.ts';
import * as student from './student.ts';
import { ensureCharacterStarters, studentChoose } from './characters.ts';

// Totals and the last 30 seconds ride on the polled lesson state (D-045, D-220); the rules and this lesson's gives come from the module's own classroom GET.
export const classPointsLessonState: LessonStateContributor = {
  key: 'classPoints',
  stamp: (ctx, context, lesson) => svc.classPointsStamp(ctx, context, lesson),
  body: (ctx, context, lesson) => svc.classPointsState(ctx, context, lesson),
};

export function registerClassPointsRoutes(app: FastifyInstance, deps: AppDeps) {
  // The starter rules follow the class language (D-172): untouched names get a language switched on later.
  onClassLanguageChanged(svc.completeStarterLabels);
  // The teacher's built-in pictures (the starting set and the staged characters, S51) exist from the day Class Points is switched on, so a child's first visit already has something to choose (D-223).
  onContextModuleEnabled((ctx, context, module) => { if (module === 'classPoints') ensureCharacterStarters(ctx, context.teacherId); });
  route(app, deps, C.classroomClassPoints, (ctx, input) => svc.classroomView(ctx, input.contextId, input.lessonId));
  route(app, deps, C.listPointRules, (ctx, input) => svc.listRules(ctx, input.contextId));
  route(app, deps, C.createPointRule, (ctx, input) => svc.createRule(ctx, input));
  route(app, deps, C.updatePointRule, (ctx, input) => svc.updateRule(ctx, input));
  route(app, deps, C.setPointRuleArchived, (ctx, input) => svc.setRuleArchived(ctx, input.ruleId, input.archived));
  route(app, deps, C.orderPointRules, (ctx, input) => svc.orderRules(ctx, input));
  route(app, deps, C.copyPointRules, (ctx, input) => svc.copyRules(ctx, input));
  route(app, deps, C.classPointsOverview, (ctx, input) => svc.overview(ctx, input.contextId));
  route(app, deps, C.classPointsHistory, (ctx, input) => svc.history(ctx, input));
  route(app, deps, C.voidPoint, (ctx, input) => svc.voidPoint(ctx, input.eventId, input.reason));
  route(app, deps, C.resetPoints, (ctx, input) => svc.reset(ctx, input));
  route(app, deps, C.undoPointReset, (ctx, input) => svc.undoReset(ctx, input.batchId));
  registerCharacterRoutes(app, deps);
  // Reward steps, privileges and taking a reward away (S38b): all teacher access.
  route(app, deps, S.listPointSteps, (ctx, input) => steps.listSteps(ctx, input.contextId));
  route(app, deps, S.createPointStep, (ctx, input) => steps.createStep(ctx, input));
  route(app, deps, S.updatePointStep, (ctx, input) => steps.updateStep(ctx, input));
  route(app, deps, S.setPointStepArchived, (ctx, input) => steps.setStepArchived(ctx, input.stepId, input.archived));
  route(app, deps, S.previewPointStep, (ctx, input) => steps.previewStep(ctx, input.contextId, input.threshold, input.stepId));
  route(app, deps, S.listPrivileges, (ctx, input) => steps.listPrivileges(ctx, input.contextId));
  route(app, deps, S.setPrivilegeState, (ctx, input) => steps.setPrivilegeState(ctx, input));
  route(app, deps, S.privilegesOwed, (ctx) => steps.privilegesOwed(ctx));
  route(app, deps, S.takeAwayReward, (ctx, input) => steps.takeAway(ctx, input.reachedId, input.reason));
  route(app, deps, S.giveBackReward, (ctx, input) => steps.giveBack(ctx, input.reachedId));
  // The student page's own part (S38d): student access, the child from the link session.
  route(app, deps, ST.studentChooseCharacter, (ctx, input) => studentChoose(ctx, input));
  route(app, deps, ST.studentSeenRewards, (ctx, input) => student.markSeen(ctx, input.reachedIds));
}
