import type { FastifyInstance } from 'fastify';
import * as C from '../../../shared/contracts/classPoints.ts';
import type { AppDeps } from '../../lib/context.ts';
import { route } from '../../lib/http.ts';
import type { LessonStateContributor } from '../lessons/service.ts';
import { onClassLanguageChanged } from '../school/service.ts';
import { registerCharacterRoutes } from './characterRoutes.ts';
import * as svc from './service.ts';

// Totals and the last 30 seconds ride on the polled lesson state (D-045, D-220); the rules and this lesson's gives come from the module's own classroom GET.
export const classPointsLessonState: LessonStateContributor = {
  key: 'classPoints',
  stamp: (ctx, context) => svc.classPointsStamp(ctx, context),
  body: (ctx, context, lesson) => svc.classPointsState(ctx, context, lesson),
};

export function registerClassPointsRoutes(app: FastifyInstance, deps: AppDeps) {
  // The starter rules follow the class language (D-172): untouched names get a language switched on later.
  onClassLanguageChanged(svc.completeStarterLabels);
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
}
