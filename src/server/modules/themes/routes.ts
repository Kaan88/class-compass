import type { FastifyInstance } from 'fastify';
import { BUNDLE_LIMITS } from '../../../shared/themePackage/bundle.ts';
import { invalid } from '../../lib/errors.ts';
import { hasStoredThemePicture, readThemePicture } from './assets.ts';
import { inspectBundleZip } from './bundle.ts';
import { registerThemeBuildRoutes } from './builds/routes.ts';
import { BundleFault, bundleFailure } from './bundleReport.ts';
import * as C from '../../../shared/contracts/themes.ts';
import type { AppDeps } from '../../lib/context.ts';
import { rawRoute, route } from '../../lib/http.ts';
import { markTeacherBuildReturned } from './builds/service.ts';
import { availableThemes, createTheme, deleteTheme, getTheme, listThemes, proposeTheme, publicTheme, replaceTheme, setThemeStatus, validateTheme, exportBundle, publishRevision, saveBundleDraft, sendBackThemeRevision } from './service.ts';

export function registerThemeRoutes(app: FastifyInstance, deps: AppDeps) {
  registerThemeBuildRoutes(app, deps);
  route(app, deps, C.listCustomThemes, (ctx) => listThemes(ctx));
  // Registered before `/:key` routes so "validate" is never read as a key.
  route(app, deps, C.validateCustomTheme, (ctx, input) => validateTheme(ctx, input));
  route(app, deps, C.getCustomTheme, (ctx, input) => getTheme(ctx, input));
  route(app, deps, C.createCustomTheme, (ctx, input) => createTheme(ctx, input));
  route(app, deps, C.proposeCustomTheme, (ctx, input) => proposeTheme(ctx, input));
  route(app, deps, C.replaceCustomTheme, (ctx, input) => replaceTheme(ctx, input));
  route(app, deps, C.enableCustomTheme, (ctx, input) => setThemeStatus(ctx, input.key, 'enabled'));
  route(app, deps, C.disableCustomTheme, (ctx, input) => setThemeStatus(ctx, input.key, 'disabled'));
  route(app, deps, C.deleteCustomTheme, (ctx, input) => deleteTheme(ctx, input));
  route(app, deps, C.availableThemes, (ctx, input) => availableThemes(ctx, input.motion === '1'));
  rawRoute(app, deps, C.importThemeBundle, async (ctx, input, { req }) => {
    let bytes: Buffer | undefined;
    const badBundle = (report: C.ThemeReportDto) => invalid('The theme bundle has errors', { reason: 'THEME_BUNDLE_INVALID', report });
    try {
      // Fastify flags a file on reaching its limit; allow exactly the advertised maximum.
      for await (const part of req.parts({ limits: { fileSize: BUNDLE_LIMITS.zip + 1, parts: 2, files: 1, fields: 0 } })) {
        if (bytes || part.type !== 'file' || part.fieldname !== 'file') throw new BundleFault('upload');
        bytes = await part.toBuffer();
        if (part.file.truncated) throw new BundleFault('compressedSize');
      }
      if (!bytes) throw new BundleFault('upload');
    } catch (error) {
      const reason = error && typeof error === 'object' && 'code' in error && error.code === 'FST_REQ_FILE_TOO_LARGE' ? 'compressedSize' : 'upload';
      throw badBundle(bundleFailure(error instanceof BundleFault ? error : new BundleFault(reason)));
    }
    const checked = await inspectBundleZip(bytes, (sha) => hasStoredThemePicture(ctx.db, sha));
    if (!checked.pkg) throw badBundle(checked.report);
    if (input.replaceRevision !== undefined && input.replaceKey !== checked.pkg.key) throw invalid('The package key does not match this theme', { reason: 'THEME_KEY_MISMATCH' });
    return saveBundleDraft(ctx, checked.pkg, checked.report, checked.assets, input.replaceRevision);
  }, { rateLimit: { max: 10, timeWindow: '1 minute' } });
  rawRoute(app, deps, C.exportThemeBundle, (ctx, input, { reply }) => {
    const contents = exportBundle(ctx, input.key, input.revision);
    const key = input.revision === undefined ? input.key : `${input.key}-r${input.revision}`;
    reply.type('application/zip').header('Content-Disposition', `attachment; filename="${key}.cctheme"`).header('Cache-Control', 'no-store').send(contents);
    return {};
  });
  route(app, deps, C.publishThemeRevision, (ctx, input) => publishRevision(ctx, input.key, input.revision, { digest: input.reviewDigest }));
  route(app, deps, C.sendBackThemeRevision, (ctx, input) => sendBackThemeRevision(ctx, input, markTeacherBuildReturned));
  route(app, deps, C.rollbackThemeRevision, (ctx, input) => publishRevision(ctx, input.key, input.revision, { rollback: true }));

  for (const [access, ep] of [['public', C.themePicture], ['admin', C.adminThemePicture], ['teacher', C.teacherThemePicture]] as const) {
    rawRoute(app, deps, ep, (ctx, input, { reply }) => {
      reply.header('Cache-Control', 'no-store');
      const bytes = readThemePicture(ctx, input.key, input.sha, access, 'revision' in input && typeof input.revision === 'number' ? input.revision : undefined);
      reply.type('image/webp')
        .header('X-Content-Type-Options', 'nosniff')
        .header('Content-Security-Policy', 'sandbox')
        .header('Cache-Control', access === 'public' ? 'private, max-age=2592000, immutable' : 'no-store')
        .send(bytes);
      return {};
    });
  }
  // Conditional GET (D-045): screens that show the theme re-check it cheaply and pick up a replaced package.
  route(app, deps, C.publicCustomTheme, (ctx, input, { req, reply }) => {
    const { etag, body } = publicTheme(ctx, input);
    reply.header('ETag', etag);
    if (req.headers['if-none-match'] === etag) {
      reply.code(304).send();
      return body;
    }
    return body;
  });
}
