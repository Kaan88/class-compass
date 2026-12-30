import type { FastifyInstance } from 'fastify';
import * as C from '../../../../shared/contracts/themeBuilds.ts';
import { BUNDLE_LIMITS } from '../../../../shared/themePackage/bundle.ts';
import type { AppDeps } from '../../../lib/context.ts';
import { AppError, invalid } from '../../../lib/errors.ts';
import { rawRoute, route } from '../../../lib/http.ts';
import { hashThemeAsset } from '../../files/themePicture.ts';
import {
  cancelBuildPictures, createThemeBuild, deleteThemeBuild, getThemeBuild, listThemeBuilds,
  makeBuildPictures, readBuildPicture, readRefusedBuildPicture, resumeThemeBuild, saveThemeBuild, startThemeBuildRunner,
  updateBuildPicture, updateThemeBuild, uploadBuildPicture,
} from './service.ts';

export function registerThemeBuildRoutes(app: FastifyInstance, deps: AppDeps) {
  const stop = startThemeBuildRunner(deps, (code, detail) => app.log.warn({ code, ...detail }, 'theme build'));
  app.addHook('onClose', stop);
  route(app, deps, C.listThemeBuilds, listThemeBuilds);
  route(app, deps, C.getThemeBuild, async (ctx, input, { req, reply }) => {
    const build = await getThemeBuild(ctx, input);
    // The view can also change without a build write (picture budget setting or a file absent after restore).
    const etag = `"${hashThemeAsset(Buffer.from(JSON.stringify(build)))}"`;
    reply.header('ETag', etag);
    if (req.headers['if-none-match'] === etag) reply.code(304).send();
    return build;
  });
  route(app, deps, C.createThemeBuild, createThemeBuild);
  route(app, deps, C.resumeThemeBuild, resumeThemeBuild);
  route(app, deps, C.updateThemeBuild, updateThemeBuild);
  route(app, deps, C.updateBuildPicture, updateBuildPicture);
  route(app, deps, C.makeBuildPictures, makeBuildPictures);
  route(app, deps, C.cancelBuildPictures, cancelBuildPictures);
  route(app, deps, C.saveThemeBuild, saveThemeBuild);
  route(app, deps, C.deleteThemeBuild, deleteThemeBuild);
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
  rawRoute(app, deps, C.themeBuildPicture, (ctx, input, { reply }) => {
    reply.header('Cache-Control', 'no-store');
    const bytes = readBuildPicture(ctx, input);
    reply.type('image/webp').header('X-Content-Type-Options', 'nosniff').header('Content-Security-Policy', 'sandbox').send(bytes);
    return {};
  });
}
