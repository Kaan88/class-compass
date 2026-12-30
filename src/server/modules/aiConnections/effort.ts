/**
 * Which thinking levels a model accepts (D-358), found out by "Test connection" the cheapest sound way:
 *
 * - Anthropic and OpenRouter publish it per model (`GET /v1/models/{id}` → `capabilities.effort`;
 *   `GET /model/{author}/{slug}` → `reasoning.supported_efforts`): one request that costs nothing.
 * - OpenAI, Gemini and OpenAI-compatible servers publish nothing of the kind, so the model is asked, with
 *   the test tool in the request as in a chat. First the highest documented level, the one most often refused:
 *   a refusal costs nothing and often names every level that would do. When it names none, one more
 *   question with `high`, the level that every documented list of a model with levels has (several lists lack `low`,
 *   `medium` or `minimal`). A chosen level is asked too. Gemini gets one more when it refused them all, with a
 *   token budget instead of a level (Gemini 2.5). Never one request per level: what was neither
 *   listed, accepted nor refused stays "not tried".
 *
 * Nothing here holds school data. A question that failed for another reason (a time limit, a busy
 * provider) says nothing about the levels: the earlier marks then stay.
 */
import { EFFORTS_OF_TYPE, type AiEffort } from '../../../shared/aiConnections.ts';
import type { AppDeps } from '../../lib/context.ts';
import { ANTHROPIC_VERSION } from './adapters/anthropic.ts';
import type { EffortRequest } from './adapters/types.ts';
import { AiCallError, aiRequest, readJson } from './http.ts';
import { targetOf, type ConnectionRow } from './provider.ts';

export interface FoundEfforts {
  accepted: AiEffort[];
  refused: AiEffort[];
  form: EffortRequest['form'];
  /** A later question failed for another reason: only these levels are new, everything known before stays. */
  partial?: boolean;
}

/** The output cap of a level question: room for a little thinking; a reply cut off by it still shows the level was accepted. */
export const EFFORT_PROBE_MAX_TOKENS = 2048;

/** The level asked after a refusal that named none: a model that refuses this one too takes no level. */
const ORDINARY: AiEffort = 'high';

/** Asks the model one tiny question with a level. Resolves when it was accepted; throws `AiCallError`. */
export type AskEffort = (effort: EffortRequest, timeoutMs: number) => Promise<unknown>;

const get = async (url: string, headers: Record<string, string>, policy: 'public' | 'local', timeoutMs: number): Promise<any> => readJson(await aiRequest({ url, method: 'GET', headers: { accept: 'application/json', ...headers }, policy, totalTimeoutMs: timeoutMs }));

/** A list from the provider: everything documented that is not on it counts as refused. */
const listed = (documented: readonly AiEffort[], accepted: AiEffort[], form: FoundEfforts['form'] = null): FoundEfforts => ({ accepted, refused: documented.filter((e) => !accepted.includes(e)), form });

async function fromAnthropic(deps: AppDeps, row: ConnectionRow, model: string, timeoutMs: number, beforeSend?: () => void): Promise<FoundEfforts | null> {
  const t = await targetOf(deps, row);
  beforeSend?.();
  const d = await get(`${t.baseUrl}/v1/models/${encodeURIComponent(model)}`, { 'anthropic-version': ANTHROPIC_VERSION, ...(t.secret ? { 'x-api-key': t.secret } : {}) }, t.policy, timeoutMs);
  const c = d?.capabilities;
  if (!c?.effort || typeof c.effort !== 'object') return null;
  const accepted = c.effort.supported === true ? EFFORTS_OF_TYPE.anthropic.filter((e) => c.effort[e]?.supported === true) : [];
  return listed(EFFORTS_OF_TYPE.anthropic, accepted, c.thinking?.types?.adaptive?.supported === true ? 'adaptive' : null);
}

async function fromOpenRouter(deps: AppDeps, row: ConnectionRow, model: string, timeoutMs: number, beforeSend?: () => void): Promise<FoundEfforts | null> {
  const t = await targetOf(deps, row);
  beforeSend?.();
  const d = await get(`${t.baseUrl}/model/${model.split('/').map(encodeURIComponent).join('/')}`, t.secret ? { authorization: `Bearer ${t.secret}` } : {}, t.policy, timeoutMs);
  const m = d?.data ?? d;
  if (!m || typeof m !== 'object' || typeof m.id !== 'string') return null;
  const all = EFFORTS_OF_TYPE.openrouter;
  // Their rules: no list means no choice of level; null means every level OpenRouter knows.
  const efforts = m.reasoning?.supported_efforts;
  return listed(all, efforts === null ? [...all] : Array.isArray(efforts) ? all.filter((e) => efforts.includes(e)) : []);
}

async function byAsking(row: ConnectionRow, chosen: AiEffort | null, ask: AskEffort, left: () => number): Promise<FoundEfforts | null> {
  const documented = EFFORTS_OF_TYPE[row.type];
  const top = documented[documented.length - 1];
  if (!top) return null;
  const accepted: AiEffort[] = [];
  const refused: AiEffort[] = [];
  /** True: accepted. False: refused because of the level. Anything else is thrown (nothing learned). */
  const accepts = async (effort: EffortRequest): Promise<true | { list: AiEffort[] | null }> => {
    if (left() <= 0) throw new AiCallError('TIMEOUT', null, false);
    try {
      await ask(effort, left());
      return true;
    } catch (e) {
      if (!(e instanceof AiCallError) || !e.effortRefusal) throw e;
      // A list that names the refused level is not a list of what this model takes.
      const list = e.effortRefusal.accepted?.filter((x) => documented.includes(x)) ?? null;
      return { list: list?.length && !list.includes(effort.level) ? list : null };
    }
  };
  const first = await accepts({ level: top, form: null });
  if (first !== true && first.list) return listed(documented, first.list);
  (first === true ? accepted : refused).push(top);
  // The chosen level, and after a refusal `ORDINARY`, unless the first answer already settled it.
  const next = new Set<AiEffort>([...(chosen && chosen !== top ? [chosen] : []), ...(first === true ? [] : [ORDINARY])]);
  try {
    for (const level of next) {
      const r = await accepts({ level, form: null });
      if (r === true) return { accepted: [...accepted, level], refused, form: null };
      if (r.list) return listed(documented, r.list);
      refused.push(level);
    }
    // The highest was accepted: the rest stays "not tried".
    if (first === true) return { accepted, refused, form: null };
    if (row.type === 'gemini') {
      const b = await accepts({ level: 'low', form: 'budget' });
      // The three budgets of Google's table lie inside the documented range of every model that takes one.
      if (b === true) return listed(documented, ['low', 'medium', 'high'], 'budget');
    }
    // Neither the highest nor the ordinary level, with the app's tools: this model takes none here.
    return listed(documented, []);
  } catch (e) {
    if (!(e instanceof AiCallError)) throw e;
    // A later question failed for another reason: what the earlier ones showed still holds. A Gemini model
    // that refused a level may be one that takes a budget: without that answer nothing is known.
    return row.type === 'gemini' && first !== true ? null : { accepted, refused, form: null, partial: true };
  }
}

/** The levels a model accepts, or null when nothing could be found out (the earlier marks then stay). Never throws an `AiCallError`. */
export async function findEfforts(deps: AppDeps, row: ConnectionRow, model: string, ask: AskEffort, timeoutMs: number, beforeSend?: () => void): Promise<FoundEfforts | null> {
  const started = performance.now();
  const left = () => Math.floor(timeoutMs - (performance.now() - started));
  try {
    if (row.type === 'anthropic') return await fromAnthropic(deps, row, model, timeoutMs, beforeSend);
    if (row.type === 'openrouter') return await fromOpenRouter(deps, row, model, timeoutMs, beforeSend);
    return await byAsking(row, row.modelsJson.find((m) => m.name === model)?.effort ?? null, ask, left);
  } catch (e) {
    if (e instanceof AiCallError) return null;
    throw e;
  }
}
