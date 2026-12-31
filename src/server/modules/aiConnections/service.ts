/**
 * AI connections (S19a, D-179): the school's connections (administrators) and teachers' own ones
 * (only while the administrator allows them, only visible to and usable by their owner).
 *
 * - Secrets are sealed on write (`sealConnectionSecret`), opened only by `provider.ts` just before a
 *   request, and never returned, logged, audited or exported; a response says only `hasSecret`.
 * - Every change is audited without the secret (`keyReplaced`, `keyRemoved` at most).
 * - Usage is counts and tokens per connection, account and local day (school timezone).
 * - Limits: a monthly token budget per connection and a daily message limit per account, checked by
 *   `beginAssistantMessage` (the assistant's agent loop, S19b, calls it before each message).
 * - Theme pictures (S60, D-344, THM-9): made only on the school's picture connection. `assertMayGenerate`
 *   is the one check (administrators whenever that connection's model passed its picture test; teachers
 *   only while "Teachers may make theme pictures" is also on; a teacher's own connection is never used),
 *   and `reservePictures` counts the pictures against the month, day and build budgets in the same
 *   transaction, before anything is sent.
 */
import { and, eq, isNull, like, sql } from 'drizzle-orm';
import type { z } from 'zod';
import {
  AI_PERSONAL_CONNECTIONS_MAX,
  AI_PICTURES_BUILD_DEFAULT,
  AI_PICTURES_DAILY_DEFAULT,
  AI_PICTURES_MONTHLY_DEFAULT,
  AI_SCHOOL_CONNECTIONS_MAX,
  EFFORTS_OF_TYPE,
  KEY_TYPES,
  PERSONAL_CONNECTION_TYPES,
  SECRET_REQUIRED,
  type AiConnectionType,
  type AiEffort,
  type AiPictureNotReady,
} from '../../../shared/aiConnections.ts';
import type * as C from '../../../shared/contracts/aiConnections.ts';
import { localDate } from '../../../domain/dates.ts';
import { chatgptAvailable } from '../../config.ts';
import { tx, type Db } from '../../db/client.ts';
import { aiConnectionSettings, aiConnections, aiConnectionUsage, aiOauthStates, users, type AiModelJson } from '../../db/schema.ts';
import { audit } from '../../lib/audit.ts';
import { requireUser, type AppDeps, type RequestContext } from '../../lib/context.ts';
import { newId } from '../../lib/crypto.ts';
import { AppError, conflict, invalid, notFound } from '../../lib/errors.ts';
import { getSchoolSettings } from '../school/policy.ts';
import type { FoundEfforts } from './effort.ts';
import { AiCallError } from './http.ts';
import { makesPictures, sealConnectionSecret, type ConnectionRow } from './provider.ts';
import { checkBaseUrl } from './urlSafety.ts';

type In<E extends { input: z.ZodType }> = z.infer<E['input']>;
type View = z.infer<typeof C.AiConnectionView>;
export type Scope = 'school' | 'personal';

// ---------------------------------------------------------------- settings
export function connectionSettings(db: Db): z.infer<typeof C.AiConnectionSettings> {
  const s = db.select().from(aiConnectionSettings).where(eq(aiConnectionSettings.id, 1)).get();
  return {
    defaultConnectionId: s?.defaultConnectionId ?? null,
    defaultModel: s?.defaultModel ?? null,
    teacherConnectionsAllowed: s?.teacherConnectionsAllowed ?? false,
    pictureConnectionId: s?.pictureConnectionId ?? null,
    pictureModel: s?.pictureModel ?? null,
    teacherPicturesAllowed: s?.teacherPicturesAllowed ?? false,
    pictureMonthlyLimit: s?.pictureMonthlyLimit ?? AI_PICTURES_MONTHLY_DEFAULT,
    pictureDailyLimit: s?.pictureDailyLimit ?? AI_PICTURES_DAILY_DEFAULT,
    pictureBuildLimit: s?.pictureBuildLimit ?? AI_PICTURES_BUILD_DEFAULT,
  };
}

function writeSettings(db: Db, patch: Partial<typeof aiConnectionSettings.$inferInsert>, now: number) {
  db.insert(aiConnectionSettings)
    .values({ id: 1, defaultConnectionId: null, defaultModel: null, teacherConnectionsAllowed: false, ...patch, updatedAt: now })
    .onConflictDoUpdate({ target: aiConnectionSettings.id, set: { ...patch, updatedAt: now } })
    .run();
}

// ---------------------------------------------------------------- usage
const schoolTz = (db: Db) => getSchoolSettings(db).timezone;
const today = (deps: Pick<AppDeps, 'db' | 'now'>) => localDate(deps.now(), schoolTz(deps.db));

export function usageOf(deps: Pick<AppDeps, 'db' | 'now'>, connectionId: string, userId: string | null, day = today(deps)): z.infer<typeof C.AiUsage> {
  const month = day.slice(0, 7);
  const forUser = userId ? [eq(aiConnectionUsage.userId, userId)] : [];
  const m = deps.db
    .select({
      messages: sql<number>`coalesce(sum(${aiConnectionUsage.messages}), 0)`,
      input: sql<number>`coalesce(sum(${aiConnectionUsage.inputTokens}), 0)`,
      output: sql<number>`coalesce(sum(${aiConnectionUsage.outputTokens}), 0)`,
      images: sql<number>`coalesce(sum(${aiConnectionUsage.images}), 0)`,
    })
    .from(aiConnectionUsage)
    .where(and(eq(aiConnectionUsage.connectionId, connectionId), like(aiConnectionUsage.localDate, `${month}-%`), ...forUser))
    .get();
  const d = deps.db
    .select({ messages: sql<number>`coalesce(sum(${aiConnectionUsage.messages}), 0)`, images: sql<number>`coalesce(sum(${aiConnectionUsage.images}), 0)` })
    .from(aiConnectionUsage)
    .where(and(eq(aiConnectionUsage.connectionId, connectionId), eq(aiConnectionUsage.localDate, day), ...forUser))
    .get();
  return { monthMessages: m?.messages ?? 0, monthInputTokens: m?.input ?? 0, monthOutputTokens: m?.output ?? 0, todayMessages: d?.messages ?? 0, monthImages: m?.images ?? 0, todayImages: d?.images ?? 0 };
}

/** Tokens used this month by everyone on the connection (what the budget counts). */
const monthTokens = (deps: Pick<AppDeps, 'db' | 'now'>, connectionId: string) => {
  const u = usageOf(deps, connectionId, null);
  return u.monthInputTokens + u.monthOutputTokens;
};

function bump(deps: Pick<AppDeps, 'db' | 'now'>, connectionId: string, userId: string, add: { messages?: number; inputTokens?: number; outputTokens?: number; images?: number }, day = today(deps)) {
  const m = add.messages ?? 0;
  const i = Math.max(0, Math.round(add.inputTokens ?? 0));
  const o = Math.max(0, Math.round(add.outputTokens ?? 0));
  // Pictures can be given back (`refundPictures`): never below 0 on the day's row.
  const p = Math.round(add.images ?? 0);
  deps.db
    .insert(aiConnectionUsage)
    .values({ connectionId, userId, localDate: day, messages: m, inputTokens: i, outputTokens: o, images: Math.max(0, p) })
    .onConflictDoUpdate({
      target: [aiConnectionUsage.connectionId, aiConnectionUsage.userId, aiConnectionUsage.localDate],
      set: {
        messages: sql`${aiConnectionUsage.messages} + ${m}`,
        inputTokens: sql`${aiConnectionUsage.inputTokens} + ${i}`,
        outputTokens: sql`${aiConnectionUsage.outputTokens} + ${o}`,
        images: sql`max(${aiConnectionUsage.images} + ${p}, 0)`,
      },
    })
    .run();
}

/** Adds a reply's tokens (the `usage` event of `streamChat`, or a connection test). */
export const recordTokens = (deps: Pick<AppDeps, 'db' | 'now'>, connectionId: string, userId: string, usage: { inputTokens: number; outputTokens: number }) => bump(deps, connectionId, userId, usage);

// ---------------------------------------------------------------- views
export const isSecretRequired = (type: AiConnectionType) => SECRET_REQUIRED.includes(type);

export function statusOf(deps: Pick<AppDeps, 'db' | 'now' | 'config'>, row: ConnectionRow): View['status'] {
  if (!row.enabled) return 'paused';
  if (row.type === 'chatgpt' && !chatgptAvailable(deps.config)) return 'notAvailable';
  if (isSecretRequired(row.type) && !row.secretCipher) return 'needsKey';
  if (row.monthlyTokenBudget !== null && monthTokens(deps, row.id) >= row.monthlyTokenBudget) return 'overBudget';
  return 'ready';
}

/** What is known about each documented level of a model (D-358); null before a test found out. */
function effortsView(type: AiConnectionType, m: AiModelJson): View['models'][number]['efforts'] {
  if (!m.efforts) return null;
  const { accepted, refused } = m.efforts;
  return EFFORTS_OF_TYPE[type].map((level) => ({ level, state: accepted.includes(level) ? 'accepted' : refused.includes(level) ? 'refused' : 'untried' }));
}

export function viewOf(deps: Pick<AppDeps, 'db' | 'now' | 'config'>, row: ConnectionRow): View {
  return {
    id: row.id,
    type: row.type,
    name: row.name,
    scope: row.ownerUserId ? 'personal' : 'school',
    baseUrl: row.type === 'openaiCompatible' ? row.baseUrl : null,
    localNetwork: row.localNetwork,
    models: row.modelsJson.map((m) => ({ name: m.name, testedAt: m.testedAt, text: m.text, tools: m.tools, vision: m.vision ?? null, imageTestedAt: m.imageTestedAt ?? null, image: m.image ?? null, imageReference: m.imageReference ?? null, effort: m.effort ?? null, efforts: effortsView(row.type, m) })),
    hasSecret: row.secretCipher !== null,
    secretSetAt: row.secretSetAt,
    secretSource: row.secretSource,
    monthlyTokenBudget: row.monthlyTokenBudget,
    dailyMessageLimit: row.dailyMessageLimit,
    enabled: row.enabled,
    status: statusOf(deps, row),
    // A teacher's own connection shows that teacher's usage; a school one everyone's.
    usage: usageOf(deps, row.id, row.ownerUserId),
    kvkkConfirmedAt: row.kvkkConfirmedAt,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
  };
}

const liveRows = (db: Db, ownerUserId: string | null) =>
  db
    .select()
    .from(aiConnections)
    .where(and(ownerUserId ? eq(aiConnections.ownerUserId, ownerUserId) : isNull(aiConnections.ownerUserId), isNull(aiConnections.deletedAt)))
    .all()
    .sort((a, b) => a.createdAt - b.createdAt);

export function adminView(ctx: RequestContext): z.infer<typeof C.AiConnectionsAdmin> {
  const personal = ctx.db.select({ n: sql<number>`count(*)` }).from(aiConnections).where(and(sql`${aiConnections.ownerUserId} is not null`, isNull(aiConnections.deletedAt))).get()?.n ?? 0;
  const settings = connectionSettings(ctx.db);
  const ready = pictureReadiness(ctx, settings);
  return {
    connections: liveRows(ctx.db, null).map((r) => viewOf(ctx, r)),
    settings,
    chatgptAvailable: chatgptAvailable(ctx.config),
    personalConnections: personal,
    pictures: { ready: ready.ready, reason: ready.ready ? null : ready.reason, monthImages: settings.pictureConnectionId ? usageOf(ctx, settings.pictureConnectionId, null).monthImages : 0 },
  };
}

export function ownView(ctx: RequestContext): Omit<z.infer<typeof C.OwnAiConnections>, 'proof'> {
  const user = requireUser(ctx);
  const s = connectionSettings(ctx.db);
  const def = s.defaultConnectionId ? ctx.db.select().from(aiConnections).where(and(eq(aiConnections.id, s.defaultConnectionId), isNull(aiConnections.deletedAt))).get() : undefined;
  return {
    allowed: s.teacherConnectionsAllowed,
    connections: liveRows(ctx.db, user.id).map((r) => viewOf(ctx, r)),
    // Named only while it can actually be used (not paused, keyed, within budget).
    schoolDefault: def && s.defaultModel && statusOf(ctx, def) === 'ready' ? { name: def.name, type: def.type, model: s.defaultModel } : null,
    chatgptAvailable: chatgptAvailable(ctx.config),
  };
}

// ---------------------------------------------------------------- loading with ownership
/**
 * The connection the caller may manage: a school connection for administrators, the caller's own for
 * teachers. Anything else (deleted, another teacher's, a school one for a teacher) answers 404.
 */
export function loadManaged(ctx: RequestContext, id: string, scope: Scope): ConnectionRow {
  const user = requireUser(ctx);
  const row = ctx.db.select().from(aiConnections).where(eq(aiConnections.id, id)).get();
  if (!row || row.deletedAt !== null) throw notFound('Connection');
  if (scope === 'school' ? row.ownerUserId !== null : row.ownerUserId !== user.id) throw notFound('Connection');
  return row;
}

export function assertTeachersAllowed(db: Db) {
  if (!connectionSettings(db).teacherConnectionsAllowed) throw new AppError('FEATURE_DISABLED', 'Own connections are not allowed at this school', { reason: 'AI_OWN_CONNECTIONS_OFF' });
}

const uniqueModels = (names: string[]) => [...new Set(names.map((n) => n.trim()))];

function urlFor(type: AiConnectionType, baseUrl: string | undefined, localNetwork: boolean): string | null {
  if (type !== 'openaiCompatible') {
    if (baseUrl !== undefined) throw invalid('Only an OpenAI-compatible connection takes an address', { reason: 'AI_URL_NOT_FOR_TYPE' });
    return null;
  }
  if (!baseUrl) throw invalid('An address is required', { reason: 'AI_URL_REQUIRED' });
  const checked = checkBaseUrl(baseUrl, localNetwork);
  if (!checked.ok) throw invalid('This address is not allowed', { reason: `AI_URL_${checked.reason}` });
  return checked.url;
}

function assertKeyAllowed(type: AiConnectionType, hasKey: boolean) {
  if (hasKey && !KEY_TYPES.includes(type)) throw invalid('This connection signs in with the provider instead of a key', { reason: 'AI_KEY_NOT_FOR_TYPE' });
}

function assertTypeAvailable(ctx: RequestContext, type: AiConnectionType) {
  if (type === 'chatgpt' && !chatgptAvailable(ctx.config)) throw new AppError('FEATURE_DISABLED', 'Sign in with ChatGPT is not available', { reason: 'AI_CHATGPT_NOT_AVAILABLE' });
}

// ---------------------------------------------------------------- create, update, delete
export function createConnection(ctx: RequestContext, input: In<typeof C.createAiConnection>, scope: Scope): View {
  const user = requireUser(ctx);
  if (scope === 'personal') {
    assertTeachersAllowed(ctx.db);
    if (!(PERSONAL_CONNECTION_TYPES as readonly string[]).includes(input.type)) throw invalid('Not available as a personal connection', { reason: 'AI_TYPE_NOT_ALLOWED' });
  }
  assertTypeAvailable(ctx, input.type);
  assertKeyAllowed(input.type, input.apiKey !== undefined);
  const baseUrl = urlFor(input.type, input.baseUrl, input.localNetwork);
  const now = ctx.now();
  const id = newId();
  const owner = scope === 'personal' ? user.id : null;
  return tx(ctx.db, () => {
    const n = liveRows(ctx.db, owner).length;
    const max = scope === 'personal' ? AI_PERSONAL_CONNECTIONS_MAX : AI_SCHOOL_CONNECTIONS_MAX;
    if (n >= max) throw conflict('Too many connections', { reason: 'AI_TOO_MANY_CONNECTIONS', max });
    const row: ConnectionRow = {
      id,
      ownerUserId: owner,
      type: input.type,
      name: input.name,
      baseUrl,
      localNetwork: input.type === 'openaiCompatible' ? input.localNetwork : false,
      modelsJson: uniqueModels(input.models).map((name): AiModelJson => ({ name, testedAt: null, text: null, tools: null })),
      secretCipher: input.apiKey ? sealConnectionSecret(ctx, id, input.apiKey) : null,
      secretSetAt: input.apiKey ? now : null,
      secretSource: input.apiKey ? 'pasted' : null,
      monthlyTokenBudget: input.monthlyTokenBudget,
      dailyMessageLimit: input.dailyMessageLimit,
      enabled: true,
      kvkkConfirmedAt: now,
      kvkkConfirmedBy: user.id,
      createdBy: user.id,
      createdAt: now,
      updatedAt: now,
      deletedAt: null,
    };
    ctx.db.insert(aiConnections).values(row).run();
    audit(
      ctx.db,
      ctx.actor,
      {
        action: 'ai_connection.create',
        entity: 'ai_connection',
        entityId: id,
        after: { scope, type: row.type, name: row.name, models: row.modelsJson.map((m) => m.name), hasKey: row.secretCipher !== null, baseUrl: row.baseUrl, localNetwork: row.localNetwork, monthlyTokenBudget: row.monthlyTokenBudget, dailyMessageLimit: row.dailyMessageLimit, kvkkConfirmed: true },
      },
      now,
    );
    return viewOf(ctx, row);
  });
}

/**
 * The models without their picture marks (S60), or null when there are none. The marks are the permission to make
 * theme pictures (D-344), so whatever replaces or removes a connection's key or address stores this: the new one
 * may reach another server or account, and must pass Test pictures itself.
 */
export function withoutPictureMarks(models: AiModelJson[]): AiModelJson[] | null {
  if (!models.some((m) => m.imageTestedAt != null || m.image != null || m.imageReference != null)) return null;
  return models.map((m) => ({ ...m, imageTestedAt: null, image: null, imageReference: null }));
}

export function updateConnection(ctx: RequestContext, input: In<typeof C.updateAiConnection>, scope: Scope): View {
  const row = loadManaged(ctx, input.connectionId, scope);
  if (scope === 'personal') assertTeachersAllowed(ctx.db);
  assertKeyAllowed(row.type, input.apiKey !== undefined);
  if (input.apiKey !== undefined && input.removeSecret) throw invalid('Replace or remove the key, not both', { reason: 'AI_KEY_CONFLICT' });
  const now = ctx.now();
  const patch: Partial<ConnectionRow> = {};
  const changed: Record<string, unknown> = {};
  if (input.name !== undefined && input.name !== row.name) changed.name = patch.name = input.name;
  if (input.models !== undefined) {
    const old = new Map(row.modelsJson.map((m) => [m.name, m]));
    patch.modelsJson = uniqueModels(input.models).map((name) => old.get(name) ?? { name, testedAt: null, text: null, tools: null });
    changed.models = patch.modelsJson.map((m) => m.name);
  }
  if (input.baseUrl !== undefined || input.localNetwork !== undefined) {
    if (row.type !== 'openaiCompatible') throw invalid('Only an OpenAI-compatible connection takes an address', { reason: 'AI_URL_NOT_FOR_TYPE' });
    const local = input.localNetwork ?? row.localNetwork;
    patch.baseUrl = urlFor(row.type, input.baseUrl ?? row.baseUrl ?? '', local);
    patch.localNetwork = local;
    changed.baseUrl = patch.baseUrl;
    changed.localNetwork = local;
  }
  // A saved key is never sent to a new address: changing the address or the local network setting
  // without a new key in the same request removes it (audit 2026-11-12).
  const addressChanged = patch.baseUrl !== undefined && (patch.baseUrl !== row.baseUrl || patch.localNetwork !== row.localNetwork);
  if (input.apiKey !== undefined) {
    patch.secretCipher = sealConnectionSecret(ctx, row.id, input.apiKey);
    patch.secretSetAt = Math.max(now, (row.secretSetAt ?? row.updatedAt) + 1);
    patch.secretSource = 'pasted';
    changed.keyReplaced = true;
  } else if ((input.removeSecret || addressChanged) && row.secretCipher !== null) {
    patch.secretCipher = null;
    patch.secretSetAt = null;
    patch.secretSource = null;
    changed.keyRemoved = true;
  }
  if (addressChanged || patch.secretCipher !== undefined) {
    const cleared = withoutPictureMarks(patch.modelsJson ?? row.modelsJson);
    if (cleared) {
      patch.modelsJson = cleared;
      changed.pictureMarksCleared = true;
    }
  }
  // A different address may be another server. Clear the chat test and the chosen/discovered levels.
  if (addressChanged) {
    const models = (patch.modelsJson ?? row.modelsJson).map((m) => ({ ...m, testedAt: null, text: null, tools: null, vision: null }));
    patch.modelsJson = models;
    if (models.some((m) => m.effort || m.efforts)) {
      patch.modelsJson = models.map((m) => ({ ...m, effort: null, efforts: null, effortForm: null }));
      changed.effortsCleared = true;
    }
  }
  if (input.effort !== undefined) {
    const { model, level } = input.effort;
    const models = patch.modelsJson ?? row.modelsJson;
    const mark = models.find((m) => m.name === model);
    if (!mark) throw invalid('Not one of the connection’s models', { reason: 'AI_MODEL_NOT_ALLOWED' });
    if (level !== null) {
      if (!mark.efforts) throw invalid('Test the model first', { reason: 'AI_EFFORT_NOT_TESTED' });
      if (!EFFORTS_OF_TYPE[row.type].includes(level) || mark.efforts.refused.includes(level)) throw invalid('The model does not accept this level', { reason: 'AI_EFFORT_REFUSED' });
    }
    if ((mark.effort ?? null) !== level) {
      patch.modelsJson = models.map((m) => (m.name === model ? { ...m, effort: level } : m));
      changed.effort = { model, level };
    }
  }
  if (input.monthlyTokenBudget !== undefined) changed.monthlyTokenBudget = patch.monthlyTokenBudget = input.monthlyTokenBudget;
  if (input.dailyMessageLimit !== undefined) changed.dailyMessageLimit = patch.dailyMessageLimit = input.dailyMessageLimit;
  if (input.enabled !== undefined && input.enabled !== row.enabled) changed.enabled = patch.enabled = input.enabled;
  if (!Object.keys(patch).length) return viewOf(ctx, row);
  // A running test must notice even a pause and resume (or two address edits) in the same millisecond.
  const updatedAt = Math.max(now, row.updatedAt + 1);
  return tx(ctx.db, () => {
    ctx.db.update(aiConnections).set({ ...patch, updatedAt }).where(eq(aiConnections.id, row.id)).run();
    // The school default must stay one of the connection's models, and so must the picture model (S60).
    const s = connectionSettings(ctx.db);
    if (patch.modelsJson && s.defaultConnectionId === row.id && s.defaultModel && !patch.modelsJson.some((m) => m.name === s.defaultModel)) {
      writeSettings(ctx.db, { defaultModel: null }, now);
      changed.defaultModelCleared = true;
    }
    if (patch.modelsJson && s.pictureConnectionId === row.id && s.pictureModel && !patch.modelsJson.some((m) => m.name === s.pictureModel)) {
      writeSettings(ctx.db, { pictureModel: null }, now);
      changed.pictureModelCleared = true;
    }
    audit(ctx.db, ctx.actor, { action: 'ai_connection.update', entity: 'ai_connection', entityId: row.id, after: changed }, now);
    return viewOf(ctx, { ...row, ...patch, updatedAt });
  });
}

/** Deletes a connection: the secret is erased at once; the row stays (usage history), out of every list. */
export function deleteConnection(ctx: RequestContext, id: string, scope: Scope) {
  const row = loadManaged(ctx, id, scope);
  const now = ctx.now();
  tx(ctx.db, () => {
    ctx.db.update(aiConnections).set({ deletedAt: now, secretCipher: null, secretSetAt: null, secretSource: null, enabled: false, updatedAt: now }).where(eq(aiConnections.id, row.id)).run();
    ctx.db.update(aiOauthStates).set({ usedAt: now }).where(and(eq(aiOauthStates.connectionId, row.id), isNull(aiOauthStates.usedAt))).run();
    const s = connectionSettings(ctx.db);
    const wasDefault = s.defaultConnectionId === row.id;
    if (wasDefault) writeSettings(ctx.db, { defaultConnectionId: null, defaultModel: null }, now);
    // The picture connection (S60) is cleared the same way: no pictures until another is chosen.
    const wasPictures = s.pictureConnectionId === row.id;
    if (wasPictures) writeSettings(ctx.db, { pictureConnectionId: null, pictureModel: null }, now);
    const after = { ...(wasDefault ? { defaultCleared: true } : {}), ...(wasPictures ? { pictureConnectionCleared: true } : {}) };
    audit(ctx.db, ctx.actor, { action: 'ai_connection.delete', entity: 'ai_connection', entityId: row.id, before: { scope, type: row.type, name: row.name }, after: Object.keys(after).length ? after : null }, now);
  });
  return { ok: true as const };
}

export function setSettings(ctx: RequestContext, input: In<typeof C.setAiConnectionSettings>, stopPictures: (db: Db, now: number) => void): z.infer<typeof C.AiConnectionSettings> {
  const before = connectionSettings(ctx.db);
  const next = { ...before };
  if (input.teacherConnectionsAllowed !== undefined) next.teacherConnectionsAllowed = input.teacherConnectionsAllowed;
  if (input.defaultConnectionId !== undefined) {
    next.defaultConnectionId = input.defaultConnectionId;
    if (input.defaultModel === undefined) next.defaultModel = null;
  }
  if (input.defaultModel !== undefined) next.defaultModel = input.defaultModel;
  if (next.defaultConnectionId === null) next.defaultModel = null;
  if (next.defaultConnectionId !== null) {
    const row = loadManaged(ctx, next.defaultConnectionId, 'school');
    if (next.defaultModel === null) next.defaultModel = row.modelsJson[0]?.name ?? null;
    if (!row.modelsJson.some((m) => m.name === next.defaultModel)) throw invalid('Not one of the connection’s models', { reason: 'AI_MODEL_NOT_ALLOWED' });
  }
  // Theme pictures (S60, D-344): the picture connection is a school connection of a type that makes
  // pictures (a teacher's own connection answers 404, as for the default), and its model one of its models.
  if (input.teacherPicturesAllowed !== undefined) next.teacherPicturesAllowed = input.teacherPicturesAllowed;
  if (input.pictureConnectionId !== undefined) {
    next.pictureConnectionId = input.pictureConnectionId;
    if (input.pictureModel === undefined) next.pictureModel = null;
  }
  if (input.pictureModel !== undefined) next.pictureModel = input.pictureModel;
  if (next.pictureConnectionId === null) next.pictureModel = null;
  if (next.pictureConnectionId !== null) {
    const row = loadManaged(ctx, next.pictureConnectionId, 'school');
    if (!makesPictures(row.type)) throw invalid('This kind of connection makes no pictures', { reason: 'AI_PICTURES_NOT_FOR_TYPE' });
    if (next.pictureModel === null) next.pictureModel = (row.modelsJson.find((m) => m.image === true) ?? row.modelsJson[0])?.name ?? null;
    if (!row.modelsJson.some((m) => m.name === next.pictureModel)) throw invalid('Not one of the connection’s models', { reason: 'AI_MODEL_NOT_ALLOWED' });
  }
  if (input.pictureMonthlyLimit !== undefined) next.pictureMonthlyLimit = input.pictureMonthlyLimit;
  if (input.pictureDailyLimit !== undefined) next.pictureDailyLimit = input.pictureDailyLimit;
  if (input.pictureBuildLimit !== undefined) next.pictureBuildLimit = input.pictureBuildLimit;
  if (JSON.stringify(next) === JSON.stringify(before)) return before;
  const now = ctx.now();
  tx(ctx.db, () => {
    writeSettings(ctx.db, next, now);
    if (before.teacherPicturesAllowed && !next.teacherPicturesAllowed) stopPictures(ctx.db, now);
    audit(ctx.db, ctx.actor, { action: 'ai_connection.settings', entity: 'ai_connection_settings', entityId: '1', before, after: next }, now);
  });
  return next;
}

// ---------------------------------------------------------------- use by the assistant (S19b)
/**
 * The connection and model a chat message goes to: the one asked for (a school connection, or the
 * caller's own while the administrator allows own connections), else the school default. Refuses a
 * connection that is not ready and a model that is not allowed.
 */
export function connectionForUse(ctx: RequestContext, connectionId: string | null, model: string | null): { row: ConnectionRow; model: string } {
  const user = requireUser(ctx);
  const s = connectionSettings(ctx.db);
  const id = connectionId ?? s.defaultConnectionId;
  if (!id) throw new AppError('FEATURE_DISABLED', 'No connection is set up', { reason: 'AI_NO_CONNECTION' });
  const row = ctx.db.select().from(aiConnections).where(eq(aiConnections.id, id)).get();
  if (!row || row.deletedAt !== null || (row.ownerUserId !== null && row.ownerUserId !== user.id)) throw notFound('Connection');
  if (row.ownerUserId !== null) assertTeachersAllowed(ctx.db);
  const status = statusOf(ctx, row);
  if (status === 'overBudget') throw new AppError('RATE_LIMITED', 'The connection’s monthly budget is used up', { reason: 'AI_OVER_BUDGET' });
  if (status !== 'ready') throw new AppError('FEATURE_DISABLED', 'The connection is not ready', { reason: 'AI_CONNECTION_NOT_READY', status });
  const chosen = model ?? (connectionId === null || connectionId === s.defaultConnectionId ? s.defaultModel : null) ?? row.modelsJson[0]?.name ?? null;
  if (!chosen || !row.modelsJson.some((m) => m.name === chosen)) throw invalid('Not one of the connection’s models', { reason: 'AI_MODEL_NOT_ALLOWED' });
  return { row, model: chosen };
}

/**
 * Before each assistant message (S19b): resolves the connection, checks the monthly token budget and
 * the caller's daily message limit, and counts the message, in one transaction.
 */
export function beginAssistantMessage(ctx: RequestContext, connectionId: string | null, model: string | null): { row: ConnectionRow; model: string } {
  const user = requireUser(ctx);
  return tx(ctx.db, () => {
    const used = connectionForUse(ctx, connectionId, model);
    if (used.row.dailyMessageLimit !== null && usageOf(ctx, used.row.id, user.id).todayMessages >= used.row.dailyMessageLimit)
      throw new AppError('RATE_LIMITED', 'Daily message limit reached', { reason: 'AI_DAILY_LIMIT', limit: used.row.dailyMessageLimit });
    bump(ctx, used.row.id, user.id, { messages: 1 });
    return used;
  });
}

/** A test may only send requests and store results for the configuration it started with. */
export function currentTestConnection(db: Db, row: ConnectionRow, model: string): ConnectionRow | null {
  const fresh = db.select().from(aiConnections).where(eq(aiConnections.id, row.id)).get();
  if (!fresh || fresh.deletedAt !== null || fresh.updatedAt !== row.updatedAt || fresh.baseUrl !== row.baseUrl || fresh.localNetwork !== row.localNetwork || !fresh.modelsJson.some((m) => m.name === model)) return null;
  // An access-token refresh keeps the same signed-in account and is not a configuration edit.
  if (fresh.type !== 'chatgpt' && fresh.secretCipher !== row.secretCipher) return null;
  return fresh;
}

/** Stores what a test found for one model (S60: and whether it read the test picture, `vision`). */
export function recordTest(db: Db, row: ConnectionRow, model: string, result: { text: boolean; tools: boolean; vision?: boolean }, now: number) {
  const fresh = currentTestConnection(db, row, model);
  if (!fresh) return false;
  const models = fresh.modelsJson.map((m) => (m.name === model ? { ...m, testedAt: now, text: result.text, tools: result.tools, vision: result.vision ?? false } : m));
  db.update(aiConnections).set({ modelsJson: models }).where(eq(aiConnections.id, row.id)).run();
  return true;
}

/** Changes one model's marks from a fresh row (a test runs for a while; the list may have changed meanwhile). An address changed since then is another server: nothing is stored. */
function markEfforts(db: Db, row: ConnectionRow, model: string, next: (m: AiModelJson) => Partial<AiModelJson>) {
  const fresh = db.select().from(aiConnections).where(eq(aiConnections.id, row.id)).get();
  if (!fresh || fresh.baseUrl !== row.baseUrl) return;
  db.update(aiConnections).set({ modelsJson: fresh.modelsJson.map((m) => (m.name === model ? { ...m, ...next(m) } : m)) }).where(eq(aiConnections.id, row.id)).run();
}

/** Stores which thinking levels a test found (D-358); null (nothing found out) keeps the earlier marks. The chosen level is never changed here. */
export function recordEfforts(db: Db, row: ConnectionRow, model: string, found: FoundEfforts | null) {
  if (!found) return;
  const { accepted, refused } = found;
  markEfforts(db, row, model, (m) => {
    if (!found.partial) return { efforts: { accepted, refused }, effortForm: found.form };
    const known = (e: AiEffort) => accepted.includes(e) || refused.includes(e);
    return { efforts: { accepted: [...(m.efforts?.accepted ?? []).filter((e) => !known(e)), ...accepted], refused: [...(m.efforts?.refused ?? []).filter((e) => !known(e)), ...refused] } };
  });
}

/** A real chat saw the model refuse a level (and answer without it): it is shown as refused and not sent again until a test accepts it. */
export function recordEffortRefused(db: Db, row: ConnectionRow, model: string, level: AiEffort) {
  markEfforts(db, row, model, (m) => ({
    efforts: { accepted: (m.efforts?.accepted ?? []).filter((e) => e !== level), refused: [...(m.efforts?.refused ?? []).filter((e) => e !== level), level] },
  }));
}

// ---------------------------------------------------------------- theme pictures (S60, D-344, THM-9)


/**
 * Stores what the picture test found for one model (`image`, `imageReference`), with its own time. An
 * `imageReference` left out keeps the earlier mark (the reference request was never sent, e.g. the
 * budget stopped it: that says nothing about the model). If the connection changed during the test,
 * nothing is stored and the answer is false.
 */
export function recordImageTest(db: Db, row: ConnectionRow, model: string, result: { image: boolean; imageReference?: boolean }, now: number): boolean {
  const fresh = currentTestConnection(db, row, model);
  if (!fresh) return false;
  const models = fresh.modelsJson.map((m) => (m.name === model ? { ...m, imageTestedAt: now, image: result.image, imageReference: result.imageReference ?? m.imageReference ?? null } : m));
  db.update(aiConnections).set({ modelsJson: models }).where(eq(aiConnections.id, row.id)).run();
  return true;
}

export type PictureReadiness = { ready: true; row: ConnectionRow; model: string } | { ready: false; reason: AiPictureNotReady };

/**
 * Whether the school can make theme pictures at all, whoever asks: a picture connection is chosen (a
 * live school connection of a type that makes pictures, with the chosen model in its list), it is ready
 * (on, keyed, within its token budget) and its model passed the picture test (`image`). The AI tools
 * switch (`mcpEnabled`) plays no part: it is about AI apps over MCP, not about pictures.
 */
export function pictureReadiness(deps: Pick<AppDeps, 'db' | 'now' | 'config'>, s = connectionSettings(deps.db)): PictureReadiness {
  if (!s.pictureConnectionId || !s.pictureModel) return { ready: false, reason: 'noConnection' };
  const row = deps.db.select().from(aiConnections).where(eq(aiConnections.id, s.pictureConnectionId)).get();
  // Only a live school connection: a teacher's own connection is never used for pictures.
  if (!row || row.deletedAt !== null || row.ownerUserId !== null || !makesPictures(row.type)) return { ready: false, reason: 'noConnection' };
  const mark = row.modelsJson.find((m) => m.name === s.pictureModel);
  if (!mark) return { ready: false, reason: 'noConnection' };
  if (statusOf(deps, row) !== 'ready') return { ready: false, reason: 'notReady' };
  if (mark.image !== true) return { ready: false, reason: 'notTested' };
  return { ready: true, row, model: mark.name };
}

const NOT_READY_REASON: Record<AiPictureNotReady, string> = { noConnection: 'AI_PICTURES_NO_CONNECTION', notReady: 'AI_PICTURES_NOT_READY', notTested: 'AI_PICTURES_NOT_TESTED' };

/**
 * The one check before any theme picture is made (THM-9; the admin page, S61's slot grid and S62b's
 * tools all call it, directly or through `reservePictures`): administrators may generate whenever the
 * school's picture connection is ready and its model passed the picture test; teachers only when
 * "Teachers may make theme pictures" is on as well. Pictures are made only on the school's picture
 * connection, so the answer never depends on a teacher's own connection or on the AI tools switch.
 * Returns the connection and model to use.
 */
export function assertMayGenerate(ctx: RequestContext): { row: ConnectionRow; model: string } {
  const user = requireUser(ctx);
  const s = connectionSettings(ctx.db);
  if (user.role !== 'admin' && !s.teacherPicturesAllowed) throw new AppError('FEATURE_DISABLED', 'Teachers may not make theme pictures at this school', { reason: 'AI_PICTURES_TEACHERS_OFF' });
  const ready = pictureReadiness(ctx, s);
  if (!ready.ready) throw new AppError('FEATURE_DISABLED', 'Theme pictures cannot be made yet', { reason: NOT_READY_REASON[ready.reason] });
  return { row: ready.row, model: ready.model };
}

/** Pictures this month on one connection (everyone together). */
const monthImagesOn = (deps: Pick<AppDeps, 'db' | 'now'>, connectionId: string, day: string) => usageOf(deps, connectionId, null, day).monthImages;

/** Pictures one account made today, on any connection. */
function todayImagesOf(deps: Pick<AppDeps, 'db' | 'now'>, userId: string, day: string): number {
  const r = deps.db
    .select({ images: sql<number>`coalesce(sum(${aiConnectionUsage.images}), 0)` })
    .from(aiConnectionUsage)
    .where(and(eq(aiConnectionUsage.userId, userId), eq(aiConnectionUsage.localDate, day)))
    .get();
  return r?.images ?? 0;
}

export const TEACHER_PICTURES_PER_MONTH = 60;

function monthImagesOf(deps: Pick<AppDeps, 'db' | 'now'>, userId: string, day: string): number {
  return deps.db.select({ images: sql<number>`coalesce(sum(${aiConnectionUsage.images}), 0)` })
    .from(aiConnectionUsage)
    .where(and(eq(aiConnectionUsage.userId, userId), like(aiConnectionUsage.localDate, `${day.slice(0, 7)}-%`)))
    .get()!.images;
}

/** Remaining picture allowance before a build asks for confirmation. Dispatch still reserves each call. */
export function pictureAllowance(ctx: RequestContext, used: number, withLimits = false) {
  const s = connectionSettings(ctx.db);
  const user = requireUser(ctx);
  const day = today(ctx);
  return {
    today: Math.max(0, s.pictureDailyLimit - todayImagesOf(ctx, user.id, day)),
    month: Math.max(0, s.pictureMonthlyLimit - (s.pictureConnectionId ? monthImagesOn(ctx, s.pictureConnectionId, day) : 0)),
    build: Math.max(0, s.pictureBuildLimit - used),
    ...(user.role === 'teacher' ? { teacherMonth: Math.max(0, TEACHER_PICTURES_PER_MONTH - monthImagesOf(ctx, user.id, day)) } : {}),
    ...(withLimits ? { limits: { today: s.pictureDailyLimit, month: s.pictureMonthlyLimit, build: s.pictureBuildLimit,
      ...(user.role === 'teacher' ? { teacherMonth: TEACHER_PICTURES_PER_MONTH } : {}) } } : {}),
  };
}

/** A theme build's own count of the pictures it already used, read inside the limit transaction (S61 counts its `theme_generations` rows). */
export interface PictureBuild {
  used: () => number;
}

/**
 * Checks the picture budgets and counts `count` pictures, in the caller's transaction: the month's
 * pictures on the connection, the account's pictures today, and (when given) the build's. Returns the
 * local day the pictures were counted on (give them back on that day: `refundPictures`).
 */
export function reservePicturesOn(deps: Pick<AppDeps, 'db' | 'now'>, s: z.infer<typeof C.AiConnectionSettings>, connectionId: string, userId: string, count: number, build?: PictureBuild): string {
  if (!Number.isInteger(count) || count < 1) throw invalid('Reserve at least one picture', { reason: 'AI_PICTURES_COUNT' });
  const day = today(deps);
  if (monthImagesOn(deps, connectionId, day) + count > s.pictureMonthlyLimit) throw new AppError('RATE_LIMITED', 'The month’s pictures are used up', { reason: 'AI_PICTURES_MONTH_LIMIT', limit: s.pictureMonthlyLimit });
  if (todayImagesOf(deps, userId, day) + count > s.pictureDailyLimit) throw new AppError('RATE_LIMITED', 'Today’s pictures are used up', { reason: 'AI_PICTURES_DAY_LIMIT', limit: s.pictureDailyLimit });
  if (build && build.used() + count > s.pictureBuildLimit) throw new AppError('RATE_LIMITED', 'This theme’s pictures are used up', { reason: 'AI_PICTURES_BUILD_LIMIT', limit: s.pictureBuildLimit });
  const user = deps.db.select({ role: users.role }).from(users).where(eq(users.id, userId)).get();
  if (user?.role === 'teacher' && monthImagesOf(deps, userId, day) + count > TEACHER_PICTURES_PER_MONTH) {
    throw new AppError('RATE_LIMITED', 'Your monthly pictures are used up', { reason: 'AI_PICTURES_TEACHER_MONTH_LIMIT', limit: TEACHER_PICTURES_PER_MONTH });
  }
  bump(deps, connectionId, userId, { images: count }, day);
  return day;
}

/**
 * Before pictures are made (S61 per call, S62b's tools): `assertMayGenerate`, then the budgets checked
 * and the pictures counted, all in one transaction, before anything is sent. A call that may have cost
 * money stays counted, also when it failed ("cost uncertain"); give it back with `refundPictures` only
 * when `mayHaveCharged` says nothing was charged.
 */
export function reservePictures(ctx: RequestContext, opts: { count?: number; build?: PictureBuild } = {}): { row: ConnectionRow; model: string; day: string } {
  const user = requireUser(ctx);
  return tx(ctx.db, () => {
    const used = assertMayGenerate(ctx);
    const day = reservePicturesOn(ctx, connectionSettings(ctx.db), used.row.id, user.id, opts.count ?? 1, opts.build);
    return { ...used, day };
  });
}

/**
 * Gives back a picture only when it could not have been charged, on the local `day` it was counted on
 * (`reservePictures` returns it): a call reserved before
 * midnight and refused after it must not lower the next day's count.
 */
export function refundPictures(deps: Pick<AppDeps, 'db' | 'now'>, connectionId: string, userId: string, day: string, count = 1) {
  bump(deps, connectionId, userId, { images: -Math.abs(count) }, day);
}

/**
 * A sent call may have been charged even if a timeout, an incomplete answer or a server error
 * prevented the picture from reaching us. Unknown exceptions cannot establish a refusal either.
 */
export const mayHaveCharged = (e: unknown) => !(e instanceof AiCallError) ||
  (e.sent && (e.httpStatus === null || e.httpStatus === 408 || e.httpStatus >= 500));
