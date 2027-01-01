/** THM-10: the Assistant's two human decisions. No model or model-supplied arguments on the picture buttons. */
import { and, eq } from 'drizzle-orm';
import type { z } from 'zod';
import type * as C from '../../../shared/contracts/assistantChat.ts';
import * as B from '../../../shared/contracts/themeBuilds.ts';
import { ThemePackage } from '../../../shared/themePackage/schema.ts';
import { validateThemePackage } from '../../../shared/themePackage/validate.ts';
import { tx } from '../../db/client.ts';
import { assistantMessages, customThemes, type AssistantToolCallJson } from '../../db/schema.ts';
import { requireUser, type RequestContext } from '../../lib/context.ts';
import { newId } from '../../lib/crypto.ts';
import { AppError, conflict, forbidden, invalid, notFound } from '../../lib/errors.ts';
import { translate } from '../../lib/i18n.ts';
import { pictureAllowance, pictureReadiness } from '../aiConnections/service.ts';
import { buildFailureWords, outstandingBuildPictures } from '../mcp/tools.ts';
import { buildPrompt } from '../themes/builds/pictures.ts';
import { promptGuard } from '../themes/builds/privacy.ts';
import {
  assertFreeKey, buildIdOfKey, buildIdOfOperation, buildSaveState, createThemeBuild, decidedPictures, failedBuildJobs, getThemeBuild,
  makeBuildPictures, makerTag, saveThemeBuild, themeLook,
} from '../themes/builds/service.ts';
import { assertAvailable } from './settings.ts';
import { buildPictureLabel, loadChat } from './store.ts';

export const THEME_BUILD_START = 'theme_build_start';
const MASCOT = 'mascot.idle';
type Quote = {
  key: string; name: B.ThemeBuild['name']; maker: string; left: B.BuildPicturesLeft; opId: string; prompt: string;
  buildId?: string; autoSave?: boolean; look?: ReturnType<typeof themeLook>;
};
// Stored in the existing call's JSON, not the provider history and not a new database column.
type StartFailure = z.infer<typeof C.ThemeStartFailure>;
export type ThemeStartCall = AssistantToolCallJson & { startFlow?: Quote; themeStartFailure?: StartFailure };

export function themeStartFailure(error: AppError): StartFailure {
  const reason = (error.details as { reason?: unknown } | undefined)?.reason;
  return reason === 'NAME_IN_PROMPT' || reason === 'THEME_KEY_TAKEN' ? reason : 'START_FAILED';
}

export function themeStartRefusal(reason: StartFailure): string {
  const fix = reason === 'NAME_IN_PROMPT' ? 'Use generic picture descriptions, without school, class or personal names.'
    : reason === 'THEME_KEY_TAKEN' ? 'Choose an unused theme key.' : 'Check the design and the build page before proposing a new start.';
  return `Not done (${reason}): no theme was started or picture queued. ${fix}`;
}
type CallRef = z.infer<typeof C.assistantThemeFlow.input>;
type FlowView = z.infer<typeof C.assistantThemeFlow.output>;

export function quoteThemeStart(ctx: RequestContext, args: Record<string, unknown>): Quote {
  const ready = pictureReadiness(ctx);
  if (!ready.ready) throw invalid('The school’s picture maker is not ready. Check theme_build_status.');
  const left = pictureAllowance(ctx, 0);
  if (B.picturesAvailable(left) < 1) throw invalid('There is no picture allowance left. Nothing was started.');
  const { pkg } = validateThemePackage(typeof args.package === 'string' ? args.package : JSON.stringify(args.package));
  if (!pkg) throw invalid('The theme design did not pass validation.');
  const texts = B.createThemeBuild.input.shape.texts.parse(args.texts);
  promptGuard(ctx.db)([texts.mascot, texts.scene, texts.style]);
  assertFreeKey(ctx.db, pkg.key);
  const maker = makerTag(ready);
  const { prompt, words } = buildPrompt(MASCOT, pkg, texts, '', { reference: false });
  promptGuard(ctx.db)(words);
  return { key: pkg.key, name: pkg.name, maker, left, opId: newId(), prompt, look: themeLook(pkg) };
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
    const buildId = buildIdOfKey(ctx.db, quote.key);
    if (!buildId) throw notFound('New theme build');
    patch(ctx, ref.messageId, ref.callId, { ...quote, buildId });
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

/** Use only known warning codes and slot labels, never raw validation diagnostics. */
function savedWarnings(ctx: RequestContext, b: B.ThemeBuild): string[] {
  if (b.savedRevision === null) return [];
  const row = ctx.db.select({ report: customThemes.reportJson }).from(customThemes)
    .where(and(eq(customThemes.key, b.key), eq(customThemes.revision, b.savedRevision))).get();
  const warnings = row?.report.warnings;
  if (!Array.isArray(warnings)) return [];
  const { locale } = requireUser(ctx);
  return warnings.flatMap((warning) => {
    if (warning?.code === 'BUILD_REUSE_IDLE_MASCOT') return [translate(locale, 'themes.issue.BUILD_REUSE_IDLE_MASCOT')];
    if (warning?.code === 'BUILD_PARTIAL_MASCOT') return [translate(locale, 'themes.issue.BUILD_PARTIAL_MASCOT')];
    if (warning?.code === 'BUILD_GROUND_LEFT_OUT') {
      const slot: unknown = warning.params?.slot;
      if (slot === 'pattern' || slot === 'texture' || slot === 'topBand') {
        return [translate(locale, 'themes.issue.BUILD_GROUND_LEFT_OUT', { slot: buildPictureLabel(locale, slot) })];
      }
    }
    return [];
  });
}

function viewOf(ctx: RequestContext, b: B.ThemeBuild, quote: Quote): FlowView {
  const { locale } = requireUser(ctx);
  const resting = b.pictures.find((p) => p.id === MASCOT);
  const idleSettled = B.pictureSettled(resting);
  const ownIdle = B.usesOwnPicture(resting);
  const look = { scheme: b.package.scheme === 'dark' ? 'dark' : 'light' } as const;
  const offered = b.pictures.filter((p) => !(idleSettled && B.poseNeedsOwnIdle(p.id, ownIdle)) && B.pictureOffered(p.id, look));
  const decisions = decidedPictures(ctx.db, b.id);
  const pending = outstandingBuildPictures(b);
  const idle = offered.find((p) => p.id === MASCOT);
  const mascot = !idle ? 'empty' : idle.state === 'queued' || idle.state === 'making' ? 'working'
    : idle.choice === 'none' ? 'none' : idle.baseChosen ? 'base' : ownIdle ? 'ready' : idle.state === 'failed' ? 'failed' : 'empty';
  const image = ownIdle && idle?.sha ? `/api/admin/theme-builds/${encodeURIComponent(b.id)}/pictures/mascot.idle/${idle.sha}.webp` : null;
  const label = (id: string) => buildPictureLabel(locale, id);
  const actions: FlowView['actions'] = [];
  const left = B.picturesAvailable(b.left);
  const other = offered.filter((p) => p.id !== MASCOT && !B.DERIVED_PICTURES.includes(p.id) &&
    !decisions.has(p.id) && p.failure !== 'uncertain' && (pending.includes(p) || p.state === 'failed'));
  const action = (kind: FlowView['actions'][number]['kind'], pictures: B.BuildPicture[]) => ({
    kind, pictures: pictures.map((p) => p.id), names: pictures.map((p) => label(p.id)),
    prompts: B.quoteBuildPictures(pictures).map((p) => p.prompt),
  });
  if (!b.working && b.key === quote.key && b.maker && b.savedRevision === null) {
    if (idle && !idleSettled && left >= 1 + (mascot === 'ready' ? other.length : 0)) actions.push(action('mascot', [idle]));
    // The build queue orders the empty counter before the filled one and waits for the reference.
    // Don't silently truncate this count. If the allowance is short, wait or use the build page.
    if ((mascot === 'ready' || idleSettled) && other.length && left >= other.length) {
      actions.push(action('other', other));
    }
  }
  const scene = offered.find((p) => p.id === 'scene.back');
  const missing = offered.filter((p) => !decisions.has(p.id) && (!p.sha || p.state === 'failed') &&
    !(p.id === 'scene.strip' && decisions.has('scene.back')));
  // A strip is derived; it is not a second outstanding job if its scene failed.
  const onlyFailures = missing.length > 0 && missing.every((p) =>
    p.state === 'failed' || p.id === 'scene.strip' && scene?.state === 'failed');
  const save = b.key !== quote.key ? 'blocked' : b.savedRevision !== null ? 'saved'
    : !b.working && !missing.length && b.lookNeedsSave ? 'manual'
      : !b.working && !missing.length && quote.autoSave ? 'ready'
        : !b.working && !missing.length && idleSettled ? 'manual' : 'waiting';
  let saveWithFallback: FlowView['saveWithFallback'] = null;
  if (save === 'waiting' && !b.working && onlyFailures && mascot === 'ready') {
    const plan = B.buildMascotPlan((id) => offered.some((p) => p.id === id && p.choice === 'own' && p.sha));
    const restingPictures = offered.filter((p) => p.id !== MASCOT && p.id.startsWith('mascot.') &&
      plan.source(p.id) === MASCOT).map((p) => label(p.id));
    const basePictures = offered.filter((p) => !p.id.startsWith('mascot.') && p.choice === 'base').map((p) => label(p.id));
    saveWithFallback = { basePictures, restingPictures };
  }
  // A stopped retry is still an outcome to explain when the earlier picture survives.
  const failed = offered.filter((p) => p.state === 'failed' && (p.failure !== 'cancelled' || p.sha) && !decisions.has(p.id));
  const jobs = failed.length ? failedBuildJobs(ctx.db, b.id) : [];
  const failures = failed.map((p) => {
    const latest = jobs.find((job) => job.picture === p.id && job.failure === p.failure);
    return { name: label(p.id), reason: buildFailureWords(p, locale),
      charged: !!latest && latest.reservedDay !== null && !latest.refunded, repeated: p.repeatedRefusal === true };
  });
  actions.sort((a, b) => Number(a.kind === 'mascot') - Number(b.kind === 'mascot'));
  const pkg = ThemePackage.safeParse(b.package);
  return { version: b.version, maker: b.maker, left: b.left, look: pkg.success ? themeLook(pkg.data) : undefined, mascot, image, ready: b.ready, total: b.total, working: b.working, otherNeeded: other.length,
    missing: missing.map((p) => label(p.id)), failures, actions, save, saveWithFallback, lookNeedsSave: b.lookNeedsSave,
    uncertain: failed.filter((p) => p.failure === 'uncertain').map((p) => label(p.id)),
    saveWarnings: save === 'saved' ? savedWarnings(ctx, b) : [] };
}

export async function themeFlowStatus(ctx: RequestContext, ref: CallRef) {
  const { quote, id } = loadFlow(ctx, ref);
  return viewOf(ctx, await getThemeBuild(ctx, { id }), quote);
}

export async function makeThemeFlowPictures(ctx: RequestContext, input: z.infer<typeof C.makeAssistantThemePictures.input>, unlocked: () => boolean) {
  const { quote, id, user } = loadFlow(ctx, input);
  assertAvailable(ctx, user);
  // Do not attempt to replay with a changed selection. The same operation, already stored, is a no-op.
  const replay = () => buildIdOfOperation(ctx.db, input.opId) === id;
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
  const row = buildSaveState(ctx.db, id);
  if (row?.savedRevision != null && row.key === quote.key) return { saved: true };
  const allowed = input.automatic ? view.save === 'ready'
    : input.acceptFallback ? view.saveWithFallback !== null : view.save === 'ready' || view.save === 'manual';
  if (!allowed || view.version !== input.version || row?.version !== view.version) return { saved: false };
  // No replacement argument, only the first save. If two tabs race during bundling, the service's
  // version check inhibits the later write. If another draft already exists it cannot be replaced.
  try {
    const result = await saveThemeBuild(ctx, { id, version: input.version });
    return { saved: !!result.theme };
  } catch (error) {
    if (!(error instanceof AppError) || error.code !== 'CONFLICT') throw error;
    const fresh = buildSaveState(ctx.db, id);
    return { saved: fresh?.key === quote.key && fresh.savedRevision !== null };
  }
}
