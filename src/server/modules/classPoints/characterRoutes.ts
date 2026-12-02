import type { FastifyInstance } from 'fastify';
import * as C from '../../../shared/contracts/classPointCharacters.ts';
import type { AppDeps } from '../../lib/context.ts';
import { rawRoute, route } from '../../lib/http.ts';
import { uploadPictureBatch } from './characterBatch.ts';
import * as svc from './characters.ts';

export function registerCharacterRoutes(app: FastifyInstance, deps: AppDeps) {
  route(app, deps, C.listCharacters, svc.library);
  route(app, deps, C.createCharacterGroup, svc.createGroup);
  route(app, deps, C.renameCharacterGroup, svc.renameGroup);
  route(app, deps, C.deleteCharacterGroup, svc.deleteGroup);
  rawRoute(app, deps, C.uploadCharacter, (ctx, p, { req }) => svc.uploadPicture(ctx, p, req), { rateLimit: { max: 60, timeWindow: '1 minute' } });
  // The request limits are only a guard against floods; the real budget counts pictures (150 a minute per account across both routes, `pictureBudget.ts`), because one batch re-encodes up to 50.
  rawRoute(app, deps, C.uploadCharacterBatch, (ctx, p, { req }) => uploadPictureBatch(ctx, p, req), { rateLimit: { max: C.CHARACTER_BATCH.requestsPerMinute, timeWindow: '1 minute' } });
  route(app, deps, C.editCharacter, svc.editPicture);
  route(app, deps, C.removeOwnCharacter, svc.removeOwnPicture);
  route(app, deps, C.listAdminCharacters, (ctx, input) => svc.adminLibrary(ctx, input));
  route(app, deps, C.removeAdminCharacter, svc.removeAdminPicture);
  route(app, deps, C.classroomCharacterOptions, svc.classroomOptions);
  rawRoute(app, deps, C.teacherCharacterImage, (ctx, p, { req, reply }) => svc.teacherImage(ctx, p, req, reply));
  rawRoute(app, deps, C.classroomCharacterImage, (ctx, p, { req, reply }) => svc.classroomImage(ctx, p, req, reply));
  rawRoute(app, deps, C.studentCharacterImage, (ctx, p, { req, reply }) => svc.studentImage(ctx, p, req, reply));
}
