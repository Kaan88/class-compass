import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import * as C from '../../../../shared/contracts/themeBuilds.ts';
import * as D from '../../../../shared/contracts/themeDesigns.ts';
import * as L from '../../../../shared/contracts/themeLooks.ts';
import { acceptWords, changeDesignLook, confirmDesign, designAvailability, designLook, designResult, guidedDesignIds,
  latestWords, registerDesignRunner, startDesign, startWords, wordsResult } from './design.ts';
import { BUNDLE_LIMITS } from '../../../../shared/themePackage/bundle.ts';
import type { AppDeps } from '../../../lib/context.ts';
import { AppError, invalid } from '../../../lib/errors.ts';
import { rawRoute, route } from '../../../lib/http.ts';
import { hashThemeAsset } from '../../files/themePicture.ts';
import {
  buildLook, changeBuildLook, cancelBuildPictures, copyBuiltinTheme, createThemeBuild, deleteThemeBuild, getThemeBuild, listThemeBuilds,
  makeBuildPictures, readBuildPicture, readRefusedBuildPicture, resumeThemeBuild, saveThemeBuild, startThemeBuildRunner,
  getTeacherThemeBuild, listTeacherThemeBuilds, queueBuildPictures, updateBuildPicture, updateThemeBuild, uploadBuildPicture,
} from './service.ts';

function conditional<T>(data: T, { req, reply }: { req: FastifyRequest; reply: FastifyReply }): T {
  // The view can also change without a build write (a budget, a file after restore, or a review).
  const etag = `"${hashThemeAsset(Buffer.from(JSON.stringify(data)))}"`;
  reply.header('ETag', etag);
  if (req.headers['if-none-match'] === etag) reply.code(304).send();
  return data;
}

export function registerThemeBuildRoutes(app: FastifyInstance, deps: AppDeps) {
  const stop = startThemeBuildRunner(deps, (code, detail) => app.log.warn({ code, ...detail }, 'theme build'));
  app.addHook('onClose', stop);
  app.addHook('onClose', registerDesignRunner(deps,
    (failure) => app.log.warn({ assistantProviderFailure: failure }, 'theme design provider call failed'),
    (event) => app.log.warn({ themeDesignFailure: event }, 'theme design failed')));
  route(app, deps, D.adminDesignAvailability, designAvailability);
  route(app, deps, D.teacherDesignAvailability, designAvailability);
  route(app, deps, D.adminDesign, startDesign);
  route(app, deps, D.teacherDesign, startDesign);
  route(app, deps, D.adminDesignResult, (ctx, input, meta) => conditional(designResult(ctx, input), meta));
  route(app, deps, D.teacherDesignResult, (ctx, input, meta) => conditional(designResult(ctx, input), meta));
  route(app, deps, D.adminStartDesign, (ctx, input) => getThemeBuild(ctx, { id: confirmDesign(ctx, input) }));
  route(app, deps, D.teacherStartDesign, (ctx, input) => getTeacherThemeBuild(ctx, { id: confirmDesign(ctx, input) }));
  route(app, deps, D.adminDesignLook, designLook);
  route(app, deps, D.teacherDesignLook, designLook);
  route(app, deps, D.adminEditDesignLook, (ctx, input) => changeDesignLook(ctx, input));
  route(app, deps, D.teacherEditDesignLook, (ctx, input) => changeDesignLook(ctx, input));
  route(app, deps, L.adminBuildLook, buildLook);
  route(app, deps, L.teacherBuildLook, buildLook);
  route(app, deps, L.adminEditBuildLook, (ctx, input) => changeBuildLook(ctx, input));
  route(app, deps, L.teacherEditBuildLook, (ctx, input) => changeBuildLook(ctx, input));
  route(app, deps, D.adminWords, startWords);
  route(app, deps, D.teacherWords, startWords);
  route(app, deps, D.adminWordsResult, wordsResult);
  route(app, deps, D.teacherWordsResult, wordsResult);
  route(app, deps, D.adminLatestWords, latestWords);
  route(app, deps, D.teacherLatestWords, latestWords);
  route(app, deps, D.adminAcceptWords, acceptWords);
  route(app, deps, D.teacherAcceptWords, acceptWords);
  route(app, deps, C.listThemeBuilds, (ctx) => listThemeBuilds(ctx, guidedDesignIds(ctx.db)));
  route(app, deps, C.getThemeBuild, async (ctx, input, meta) => conditional(await getThemeBuild(ctx, input), meta));
  route(app, deps, C.createThemeBuild, createThemeBuild);
  route(app, deps, C.copyBuiltinTheme, copyBuiltinTheme);
  route(app, deps, C.resumeThemeBuild, resumeThemeBuild);
  route(app, deps, C.updateThemeBuild, updateThemeBuild);
  route(app, deps, C.updateBuildPicture, updateBuildPicture);
  route(app, deps, C.makeBuildPictures, makeBuildPictures);
  route(app, deps, C.cancelBuildPictures, cancelBuildPictures);
  route(app, deps, C.saveThemeBuild, saveThemeBuild);
  route(app, deps, C.deleteThemeBuild, deleteThemeBuild);
  route(app, deps, C.teacherBuilds, listTeacherThemeBuilds);
  route(app, deps, C.teacherCopyBuiltinTheme, copyBuiltinTheme);
  route(app, deps, C.teacherBuild, (ctx, input, meta) => conditional(getTeacherThemeBuild(ctx, input), meta));
  route(app, deps, C.teacherMakeBuildPictures, (ctx, input) => {
    queueBuildPictures(ctx, input);
    return getTeacherThemeBuild(ctx, input);
  });
  route(app, deps, C.teacherCancelBuildPictures, async (ctx, input) => {
    await cancelBuildPictures(ctx, input);
    return getTeacherThemeBuild(ctx, input);
  });
  route(app, deps, C.teacherUpdateBuildPicture, async (ctx, input) => {
    await updateBuildPicture(ctx, input);
    return getTeacherThemeBuild(ctx, input);
  });
  route(app, deps, C.teacherSaveThemeBuild, async (ctx, input) => {
    const saved = await saveThemeBuild(ctx, input);
    return { saved: saved.theme !== null, build: getTeacherThemeBuild(ctx, input) };
  });
  route(app, deps, C.teacherDeleteThemeBuild, deleteThemeBuild);
  rawRoute(app, deps, C.uploadBuildPicture, async (ctx, input, { req }) => {
    let bytes: Buffer | undefined;
    const badUpload = () => invalid('Upload a single picture file', { reason: 'BUILD_PICTURE_UPLOAD' });
    const tooLarge = () => invalid('The picture exceeds the upload limit', { reason: 'BUILD_PICTURE_SIZE' });
    try {
      for await (const part of req.parts({ limits: { fileSize: BUNDLE_LIMITS.zip + 1, parts: 2, files: 1, fields: 0 } })) {
        if (bytes || part.type !== 'file' || part.fieldname !== 'file') throw badUpload();
        bytes = await part.toBuffer();
        if (part.file.truncated || bytes.length > BUNDLE_LIMITS.zip) throw tooLarge();
      }
    } catch (error) {
      if (error instanceof Error && 'code' in error && error.code === 'FST_REQ_FILE_TOO_LARGE') throw tooLarge();
      throw error instanceof AppError ? error : badUpload();
    }
    if (!bytes) throw badUpload();
    return uploadBuildPicture(ctx, input, bytes);
  }, { rateLimit: { max: 10, timeWindow: '1 minute' } });
  rawRoute(app, deps, C.refusedBuildPicture, (ctx, input, { reply }) => {
    reply.header('Cache-Control', 'no-store');
    const bytes = readRefusedBuildPicture(ctx, input);
    reply.type('image/webp').header('X-Content-Type-Options', 'nosniff').header('Content-Security-Policy', 'sandbox').send(bytes);
    return {};
  });
  for (const endpoint of [C.themeBuildPicture, C.teacherBuildPicture] as const) {
    rawRoute(app, deps, endpoint, (ctx, input, { reply }) => {
      reply.header('Cache-Control', 'no-store');
      const bytes = readBuildPicture(ctx, input);
      reply.type('image/webp').header('X-Content-Type-Options', 'nosniff').header('Content-Security-Policy', 'sandbox').send(bytes);
      return {};
    });
  }
}
