/** THM-10: the Assistant's two human decisions. No model or model-supplied arguments on the picture buttons. */
import { eq } from 'drizzle-orm';
import type { z } from 'zod';
import type * as C from '../../../shared/contracts/assistantChat.ts';
import * as B from '../../../shared/contracts/themeBuilds.ts';
import { validateThemePackage } from '../../../shared/themePackage/validate.ts';
import { tx } from '../../db/client.ts';
import { assistantMessages, themeBuildJobs, themeBuilds, type AssistantToolCallJson } from '../../db/schema.ts';
import { hashThemeAsset } from '../files/themePicture.ts';
import { requireUser, type RequestContext } from '../../lib/context.ts';
import { newId } from '../../lib/crypto.ts';
import { AppError, conflict, forbidden, invalid, notFound } from '../../lib/errors.ts';
import { pictureAllowance, pictureReadiness } from '../aiConnections/service.ts';
import { buildFailureWords, outstandingBuildPictures } from '../mcp/tools.ts';
import { buildPrompt } from '../themes/builds/pictures.ts';
import { createThemeBuild, getThemeBuild, makeBuildPictures, saveThemeBuild } from '../themes/builds/service.ts';
import { assertAvailable } from './settings.ts';
import { buildPictureLabel, loadChat } from './store.ts';

export const THEME_BUILD_START = 'theme_build_start';
const MASCOT = 'mascot.idle';
type Quote = {
  key: string; name: B.ThemeBuild['name']; maker: string; left: B.BuildPicturesLeft; opId: string; prompt: string;
  buildId?: string; autoSave?: boolean;
};
// Stored in the existing call's JSON, not the provider history and not a new database column.
export type ThemeStartCall = AssistantToolCallJson & { startFlow?: Quote };
type CallRef = z.infer<typeof C.assistantThemeFlow.input>;
type FlowView = z.infer<typeof C.assistantThemeFlow.output>;

export function quoteThemeStart(ctx: RequestContext, args: Record<string, unknown>): Quote {
  const ready = pictureReadiness(ctx);
  if (!ready.ready) throw invalid('The school’s picture maker is not ready. Check theme_build_status.');
  const left = pictureAllowance(ctx, 0);
  if (B.picturesAvailable(left) < 1) throw invalid('There is no picture allowance left. Nothing was started.');
  const { pkg } = validateThemePackage(typeof args.package === 'string' ? args.package : JSON.stringify(args.package));
  if (!pkg) throw invalid('The theme design did not pass validation.');
  // The same opaque maker tag the build endpoint will require at queue time (D-346).
  const reference = ready.row.modelsJson.some((m) => m.name === ready.model && m.imageReference === true);
  const maker = hashThemeAsset(Buffer.from(JSON.stringify([ready.row.id, ready.model, reference])));
  const texts = B.createThemeBuild.input.shape.texts.parse(args.texts);
  const { prompt } = buildPrompt(MASCOT, pkg, texts, '', { reference: false });
  return { key: pkg.key, name: pkg.name, maker, left, opId: newId(), prompt };
}

function patch(ctx: RequestContext, messageId: string, callId: string, startFlow: Quote) {
  const message = ctx.db.select().from(assistantMessages).where(eq(assistantMessages.id, messageId)).get();
  if (!message) throw notFound('Message');
  const calls = (message.toolCallsJson ?? []).map((c): ThemeStartCall => c.id === callId ? { ...c, startFlow } : c);
  ctx.db.update(assistantMessages).set({ toolCallsJson: calls }).where(eq(assistantMessages.id, messageId)).run();
}

/** Create and link atomically. The paid part then gets exactly one attempt; recovery is an explicit retry. */
export async function startThemeFlow(ctx: RequestContext, ref: CallRef, quote: Quote, args: Record<string, unknown>, unlocked: () => boolean) {
  const prepared = B.createThemeBuild.input.parse({
    source: typeof args.package === 'string' ? args.package : JSON.stringify(args.package), texts: args.texts,
  });
  const build = await tx(ctx.db, () => {
    // createThemeBuild writes synchronously; only the view it returns (picture processing) is async.
    // It refuses an existing key, so this row can only be the row created by this call.
    const view = createThemeBuild(ctx, prepared);
    const row = ctx.db.select({ id: themeBuilds.id }).from(themeBuilds).where(eq(themeBuilds.key, quote.key)).get();
    if (!row) throw notFound('New theme build');
    patch(ctx, ref.messageId, ref.callId, { ...quote, buildId: row.id });
    return { view };
  }).view;
  if (!unlocked()) return { id: build.id, queued: false };
  try {
    await makeBuildPictures(ctx, { id: build.id, pictures: [MASCOT], opId: quote.opId, maker: quote.maker, version: build.version });
    return { id: build.id, queued: true };
  } catch (error) {
    if (!(error instanceof AppError)) throw error;
    // A rejected queue is not a rejected build. The next GET reads the actual job state.
    return { id: build.id, queued: false };
  }
}

function loadFlow(ctx: RequestContext, ref: CallRef) {
  const user = requireUser(ctx);
  if (user.role !== 'admin') throw forbidden();
  const chat = loadChat(ctx, ref.chatId);
  const m = ctx.db.select().from(assistantMessages).where(eq(assistantMessages.id, ref.messageId)).get();
  const c = (m?.toolCallsJson as ThemeStartCall[] | undefined)?.find((x) => x.id === ref.callId);
  const quote = c?.startFlow;
  if (m?.chatId !== chat.id || c?.name !== THEME_BUILD_START || c.state !== 'approved' || !quote?.buildId) throw notFound('Theme build');
  return { quote, id: quote.buildId, user };
}

function viewOf(ctx: RequestContext, b: B.ThemeBuild, quote: Quote): FlowView {
  const { locale } = requireUser(ctx);
  const offered = b.pictures.filter((p) => B.pictureOffered(p.id, { scheme: b.package.scheme === 'dark' ? 'dark' : 'light' }));
  const pending = outstandingBuildPictures(b);
  const idle = offered.find((p) => p.id === MASCOT);
  const mascot = !idle ? 'empty' : idle.state === 'queued' || idle.state === 'making' ? 'working'
    : idle.state === 'failed' ? 'failed' : idle.sha ? 'ready' : 'empty';
  const image = idle?.sha ? `/api/admin/theme-builds/${encodeURIComponent(b.id)}/pictures/mascot.idle/${idle.sha}.webp` : null;
  const label = (id: string) => buildPictureLabel(locale, id);
  const actions: FlowView['actions'] = [];
  const left = B.picturesAvailable(b.left);
  const other = offered.filter((p) => p.id !== MASCOT && !B.DERIVED_PICTURES.includes(p.id) &&
    (pending.includes(p) || p.state === 'failed' && p.choice !== 'none'));
  if (!b.working && b.key === quote.key && b.maker && b.savedRevision === null) {
    if (idle && left >= 1) actions.push({ kind: 'mascot', pictures: [MASCOT], names: [label(MASCOT)] });
    // The build queue orders the empty counter before the filled one and waits for the reference.
    // Don't silently truncate this count. If the allowance is short, wait or use the build page.
    if (mascot === 'ready' && other.length && left >= other.length) {
      actions.push({ kind: 'other', pictures: other.map((p) => p.id), names: other.map((p) => label(p.id)) });
    }
  }
  const missing = offered.filter((p) => !p.sha || p.choice !== 'own' || p.state === 'failed');
  const save = b.key !== quote.key ? 'blocked' : b.savedRevision !== null ? 'saved'
    : quote.autoSave && !b.working && !missing.length ? 'ready' : 'waiting';
  actions.sort((a, b) => Number(a.kind === 'mascot') - Number(b.kind === 'mascot'));
  return { version: b.version, maker: b.maker, left: b.left, mascot, image, ready: b.ready, total: b.total, working: b.working, otherNeeded: other.length,
    missing: missing.map((p) => label(p.id)), failures: offered.filter((p) => p.state === 'failed').map((p) => ({
      name: label(p.id), reason: buildFailureWords(p, locale),
    })), actions, save };
}

export async function themeFlowStatus(ctx: RequestContext, ref: CallRef) {
  const { quote, id } = loadFlow(ctx, ref);
  return viewOf(ctx, await getThemeBuild(ctx, { id }), quote);
}

export async function makeThemeFlowPictures(ctx: RequestContext, input: z.infer<typeof C.makeAssistantThemePictures.input>, unlocked: () => boolean) {
  const { quote, id, user } = loadFlow(ctx, input);
  assertAvailable(ctx, user);
  // Do not attempt to replay with a changed selection. The same operation, already stored, is a no-op.
  const replay = () => ctx.db.select({ id: themeBuildJobs.buildId }).from(themeBuildJobs).where(eq(themeBuildJobs.opId, input.opId)).get()?.id === id;
  if (replay()) return { ok: true as const };
  const view = viewOf(ctx, await getThemeBuild(ctx, { id }), quote);
  if (replay()) return { ok: true as const };
  if (!unlocked()) throw new AppError('PIN_REQUIRED', 'Unlock to make pictures');
  const action = view.actions.find((a) => a.kind === input.kind);
  if (view.version !== input.version || view.maker !== input.maker || !action ||
      action.pictures.length !== input.pictures.length || !action.pictures.every((p, i) => p === input.pictures[i])) {
    throw conflict('Review the new picture count and allowance', { reason: 'BUILD_CHANGED' });
  }
  // The service writes synchronously (and checks the version, maker and allowance inside that write).
  // The save permission and the queue commit together, including if this HTTP reply is lost.
  await tx(ctx.db, () => {
    const build = makeBuildPictures(ctx, { ...input, id });
    if (input.kind === 'other') patch(ctx, input.messageId, input.callId, { ...quote, autoSave: true });
    return { build };
  }).build;
  return { ok: true as const };
}

export async function saveThemeFlow(ctx: RequestContext, input: z.infer<typeof C.saveAssistantTheme.input>, unlocked: () => boolean) {
  const { quote, id, user } = loadFlow(ctx, input);
  assertAvailable(ctx, user);
  const view = viewOf(ctx, await getThemeBuild(ctx, { id }), quote);
  if (!unlocked()) throw new AppError('PIN_REQUIRED', 'Unlock to save the draft');
  if (view.save === 'saved') return { saved: true };
  const row = ctx.db.select().from(themeBuilds).where(eq(themeBuilds.id, id)).get();
  if (row?.savedRevision != null && row.key === quote.key) return { saved: true };
  if (view.save !== 'ready' || view.version !== input.version || row?.version !== view.version) return { saved: false };
  // No replacement argument, only the first save. If two tabs race during bundling, the service's
  // version check inhibits the later write. If another draft already exists it cannot be replaced.
  try {
    const result = await saveThemeBuild(ctx, { id });
    return { saved: !!result.theme };
  } catch (error) {
    if (!(error instanceof AppError) || error.code !== 'CONFLICT') throw error;
    const fresh = ctx.db.select().from(themeBuilds).where(eq(themeBuilds.id, id)).get();
    return { saved: fresh?.key === quote.key && fresh.savedRevision !== null };
  }
}
