/**
 * Assistant connections (S19a, D-179): the school's connections on Admin → AI tools, a teacher's own
 * connections on the Profile (only while the administrator allows them), and the page a provider's
 * sign-in returns to. A key is typed once and never shown again: the lists say only whether one is
 * stored. "Test" runs two tiny requests (text, then one tool call) and marks the model.
 *
 * Theme pictures (S60, D-344, THM-9): on a school connection that makes pictures, "Test pictures"
 * marks a model; the "Theme pictures" part chooses the picture connection, whether teachers may make
 * theme pictures (off by default) and the picture budgets, and says when pictures cannot be made yet.
 *
 * Thinking level (D-358): each model has a choice of how hard it thinks, with only the levels its test did
 * not see refused; refused ones are named, and an untested model shows the provider's default.
 *
 * On a screen that a yes on a phone signed in (D-357), adding, changing, testing or signing in one's own
 * connection asks for the PIN or password first; deleting one does not.
 */
import { useId, useRef, useState } from 'react';
import { Link } from '@tanstack/react-router';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import type { z } from 'zod';
import '../../shared/i18n/areas/aiConnections.ts';
import {
  AI_PICTURES_BUILD_MAX,
  AI_PICTURES_DAILY_MAX,
  AI_PICTURES_MONTHLY_MAX,
  EFFORTS_OF_TYPE,
  KEY_TYPES,
  OAUTH_TYPES,
  PERSONAL_CONNECTION_TYPES,
  PICTURE_TYPES,
  SECRET_REQUIRED,
  type AiConnectionType,
  type AiEffort,
} from '../../shared/aiConnections.ts';
import * as C from '../../shared/contracts/aiConnections.ts';
import type { Proof } from '../../shared/contracts/ownAccount.ts';
import { call } from '../lib/api.ts';
import { errorText } from '../lib/errors.ts';
import { useI18n } from '../lib/i18n.tsx';
import { showToast } from '../lib/toast.ts';
import { useRun } from '../lib/useRun.ts';
import { Button } from '../ui/Button.tsx';
import { DialogActions, Modal } from '../ui/Dialog.tsx';
import { Alert } from '../ui/Feedback.tsx';
import { OffHint } from '../ui/OffHint.tsx';
import { Select, TextArea, TextField, Toggle } from '../ui/Fields.tsx';
import { InlineConfirmButton } from '../ui/InlineConfirm.tsx';
import { IconLock, IconPlus } from '../ui/icons.tsx';
import { DataTable } from '../ui/Layout.tsx';
import { ConsentGate } from './Lock.tsx';
import { ProofDialog, useProof, type ProofForm } from './Proof.tsx';

export const AI_CONN_ADMIN_KEY = ['sensitive', 'ai-connections', 'admin'] as const;
export const AI_CONN_OWN_KEY = ['sensitive', 'ai-connections', 'own'] as const;

type Scope = 'school' | 'personal';
type T = ReturnType<typeof useI18n>['t'];

const API = {
  school: { key: AI_CONN_ADMIN_KEY, create: C.createAiConnection, update: C.updateAiConnection, del: C.deleteAiConnection, test: C.testAiConnection, oauth: C.startAiConnectionOAuth },
  personal: { key: AI_CONN_OWN_KEY, create: C.createOwnAiConnection, update: C.updateOwnAiConnection, del: C.deleteOwnAiConnection, test: C.testOwnAiConnection, oauth: C.startOwnAiConnectionOAuth },
} as const;

/** The scope's endpoints. The school's take the same calls without a proof, which is empty there. */
const apiOf = (scope: Scope) => API[scope] as (typeof API)['personal'];

const fmtNumber = (locale: string, n: number) => new Intl.NumberFormat(locale === 'tr' ? 'tr-TR' : 'en-GB').format(n);

/** A whole number above 0 (and at most `max`), or null for an empty field; undefined when the text is not valid. */
function limitOf(text: string, max = Number.MAX_SAFE_INTEGER): number | null | undefined {
  const s = text.trim().replace(/[\s.,]/gu, '');
  if (!s) return null;
  if (!/^\d+$/u.test(s) || Number(s) < 1 || Number(s) > max) return undefined;
  return Number(s);
}

/** What "Test" last found for a model; whole sentences per language (S60: with or without "reads pictures"). */
export function modelMark(t: T, m: C.AiModelView): string {
  if (m.testedAt === null) return t('aiConn.model.untested');
  if (m.tools) return t(m.vision ? 'aiConn.model.toolsOkVision' : 'aiConn.model.toolsOk');
  if (m.text) return t(m.vision ? 'aiConn.model.textOnlyVision' : 'aiConn.model.textOnly');
  return t('aiConn.model.failed');
}

/** What "Test pictures" last found for a model (S60). */
export function pictureMark(t: T, m: C.AiModelView): string {
  if (m.imageTestedAt === null) return t('aiConn.pictureMark.untested');
  if (m.image && m.imageReference) return t('aiConn.pictureMark.withReference');
  if (m.image) return t('aiConn.pictureMark.ok');
  return t('aiConn.pictureMark.failed');
}

/** The picture test's result in words (S60). */
export function pictureTestText(t: T, model: string, r: C.AiPictureTestResult): string {
  // A picture budget stopped a request before it was sent: say which one, not a failure of the connection.
  if (r.connectionChanged) return t('aiConn.pictureChanged', { model });
  if (r.pictureLimit) {
    const reason = t(`aiConn.pictureLimit.${r.pictureLimit}` as const);
    return r.image ? t('aiConn.pictureTestReferenceNotTried', { model, reason }) : t('aiConn.pictureTestNotRun', { model, reason });
  }
  const reason = r.failure ? t(`aiConn.failure.${r.failure}` as const) : '';
  if (r.image && r.failure === 'OVER_BUDGET') return t('aiConn.pictureTestReferenceNotTried', { model, reason });
  if (r.image && r.imageReference) return t('aiConn.pictureTestOk', { model });
  if (r.image) return t('aiConn.pictureTestNoReference', { model, reason });
  return t('aiConn.pictureTestFailed', { model, reason });
}

export function testResultText(t: T, model: string, r: C.AiTestResult): string {
  if (r.ok) return t('aiConn.testOk', { model });
  // Text worked; the tool request either got no tool call or failed (e.g. a server without tool support).
  if (r.text && !r.tools) return r.failure ? t('aiConn.testToolsFailed', { model, reason: t(`aiConn.failure.${r.failure}` as const) }) : t('aiConn.testTextOnly', { model });
  return t('aiConn.testFailed', { model, reason: r.failure ? t(`aiConn.failure.${r.failure}` as const) : '' });
}

// ---------------------------------------------------------------- the form (add and edit)
function ConnectionForm({
  scope,
  editing,
  isOpen,
  onClose,
  chatgptAvailable,
  needs,
}: {
  scope: Scope;
  needs: Proof;
  editing: C.AiConnectionView | null;
  isOpen: boolean;
  onClose: () => void;
  chatgptAvailable: boolean;
}) {
  const { t } = useI18n();
  const qc = useQueryClient();
  const types = (scope === 'school' ? C.AiConnectionTypeSchema.options : PERSONAL_CONNECTION_TYPES).filter((x) => x !== 'chatgpt' || chatgptAvailable);
  const [type, setType] = useState<AiConnectionType>(editing?.type ?? 'anthropic');
  const [name, setName] = useState(editing?.name ?? '');
  const [baseUrl, setBaseUrl] = useState(editing?.baseUrl ?? '');
  const [localNetwork, setLocalNetwork] = useState(editing?.localNetwork ?? false);
  const [apiKey, setApiKey] = useState('');
  const [removeKey, setRemoveKey] = useState(false);
  const [models, setModels] = useState(editing?.models.map((m) => m.name).join('\n') ?? '');
  const [budget, setBudget] = useState(editing?.monthlyTokenBudget ? String(editing.monthlyTokenBudget) : '');
  const [daily, setDaily] = useState(editing?.dailyMessageLimit ? String(editing.dailyMessageLimit) : '');
  const [enabled, setEnabled] = useState(editing?.enabled ?? true);
  const [kvkk, setKvkk] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const proof = useProof(needs, { focusFirst: false });
  const api = apiOf(scope);
  const takesKey = KEY_TYPES.includes(type);
  const keyLabel = editing
    ? t('aiConn.form.replaceKey')
    : type === 'openaiCompatible'
      ? t('aiConn.form.apiKeyOptional')
      : type === 'openrouter'
        ? t('aiConn.form.apiKeyOpenRouter')
        : t('aiConn.form.apiKey');
  const title = editing ? t('aiConn.editTitle', { name: editing.name }) : t('aiConn.addTitle');
  // Only a new sign-in helps: say so before anything is typed.
  if (!proof.possible)
    return (
      <Modal isOpen={isOpen} onOpenChange={(open) => !open && onClose()} title={title} testId="ai-conn-dialog" closeButton>
        {proof.field}
      </Modal>
    );
  return (
    <Modal isOpen={isOpen} onOpenChange={(open) => !open && onClose()} title={title} testId="ai-conn-dialog" closeButton>
      <form
        className="cc-stack"
        onSubmit={async (e) => {
          e.preventDefault();
          setError(null);
          const list = models
            .split(/\r?\n/u)
            .map((m) => m.trim())
            .filter(Boolean);
          const b = limitOf(budget);
          const d = limitOf(daily);
          if (!name.trim()) return setError(t('aiConn.form.nameRequired'));
          if (!list.length) return setError(t('aiConn.form.modelsRequired'));
          if (b === undefined || d === undefined) return setError(t('aiConn.form.numberInvalid'));
          if (!editing && !kvkk) return setError(t('aiConn.form.kvkkRequired'));
          if (proof.missing()) return;
          setBusy(true);
          try {
            const common = { name: name.trim(), models: list, monthlyTokenBudget: b, dailyMessageLimit: d, ...(takesKey && apiKey.trim() ? { apiKey: apiKey.trim() } : {}), ...proof.given };
            const url = type === 'openaiCompatible' ? { baseUrl: baseUrl.trim(), localNetwork } : {};
            if (editing) await call(api.update, { connectionId: editing.id, ...common, ...url, enabled, ...(removeKey && !apiKey.trim() ? { removeSecret: true } : {}) } as never);
            else await call(api.create, { type, ...common, ...url, kvkkConfirmed: true } as never);
            void qc.invalidateQueries({ queryKey: api.key });
            showToast({ message: editing ? t('aiConn.saved') : t('aiConn.added'), kind: 'success' });
            onClose();
          } catch (err) {
            // A refused proof is said at its field; what it needs may have changed (a PIN set or cleared meanwhile).
            if (needs !== 'none' && proof.refused(err)) void qc.invalidateQueries({ queryKey: api.key });
            else setError(errorText(t, err));
          } finally {
            setBusy(false);
          }
        }}
      >
        {editing ? null : (
          <Select label={t('aiConn.form.type')} value={type} onChange={(v) => setType(v as AiConnectionType)} items={types.map((x) => ({ id: x, label: t(`aiConn.type.${x}` as const) }))} />
        )}
        <TextField label={t('aiConn.form.name')} description={t('aiConn.form.nameHint')} value={name} onChange={setName} isRequired maxLength={60} />
        {type === 'openaiCompatible' ? (
          <>
            <TextField label={t('aiConn.form.baseUrl')} description={t('aiConn.form.baseUrlHint')} value={baseUrl} onChange={setBaseUrl} isRequired type="url" inputMode="url" maxLength={300} />
            <label className="cc-check cc-ai-check">
              <input type="checkbox" checked={localNetwork} onChange={(e) => setLocalNetwork(e.target.checked)} />
              <span>{t('aiConn.form.localNetwork')}</span>
            </label>
            <p className="cc-field__hint" style={{ margin: 0 }}>
              {t('aiConn.form.localNetworkHint')}
            </p>
          </>
        ) : null}
        {takesKey ? <TextField label={keyLabel} description={t('aiConn.form.apiKeyHint')} type="password" autoComplete="off" value={apiKey} onChange={setApiKey} maxLength={1000} /> : null}
        {editing?.hasSecret && type === 'openaiCompatible' && !apiKey.trim() && (baseUrl.trim() !== (editing.baseUrl ?? '') || localNetwork !== editing.localNetwork) ? (
          <p className="cc-field__hint" role="status" data-testid="ai-conn-address-drops-key" style={{ margin: 0 }}>
            {t('aiConn.form.addressDropsKey')}
          </p>
        ) : null}
        {editing && type === 'openaiCompatible' && (baseUrl.trim() !== (editing.baseUrl ?? '') || localNetwork !== editing.localNetwork) ? (
          <p className="cc-field__hint" role="status" data-testid="ai-conn-address-drops-levels" style={{ margin: 0 }}>
            {t('aiConn.form.addressDropsLevels')}
          </p>
        ) : null}
        {editing?.hasSecret && takesKey ? (
          <label className="cc-check cc-ai-check">
            <input type="checkbox" checked={removeKey} onChange={(e) => setRemoveKey(e.target.checked)} />
            <span>{t('aiConn.form.removeKey')}</span>
          </label>
        ) : null}
        <TextArea label={t('aiConn.form.models')} description={t('aiConn.form.modelsHint')} value={models} onChange={setModels} rows={3} />
        {scope === 'school' ? <TextField label={t('aiConn.form.budget')} description={t('aiConn.form.budgetHint')} inputMode="numeric" value={budget} onChange={setBudget} /> : null}
        <TextField label={scope === 'school' ? t('aiConn.form.daily') : t('aiConn.form.dailyOwn')} description={t('aiConn.form.dailyHint')} inputMode="numeric" value={daily} onChange={setDaily} />
        {editing ? <Toggle label={t('aiConn.form.enabled')} description={t('aiConn.form.enabledHint')} isSelected={enabled} onChange={setEnabled} /> : null}
        {editing ? null : (
          <div className="cc-stack">
            <label className="cc-check cc-ai-check">
              <input type="checkbox" checked={kvkk} onChange={(e) => setKvkk(e.target.checked)} data-testid="ai-conn-kvkk" />
              <span>{t('aiConn.form.kvkk', { processor: t(`aiConn.processor.${type}` as const) })}</span>
            </label>
            <p className="cc-field__hint" style={{ margin: 0 }}>
              {t('aiConn.form.kvkkHint')}
            </p>
          </div>
        )}
        {proof.field}
        {error ? <Alert>{error}</Alert> : null}
        <DialogActions>
          <Button onPress={onClose}>{t('common.cancel')}</Button>
          <Button type="submit" variant="primary" isDisabled={busy}>
            {t('aiConn.form.save')}
          </Button>
        </DialogActions>
      </form>
    </Modal>
  );
}

// ---------------------------------------------------------------- the list
/** How hard one model thinks (D-358): the choice, or why there is none yet. `helpId`: the shared help line under the list. */
export function EffortChoice({ model, helpId, onChange }: { model: C.AiModelView; helpId: string; onChange: (level: AiEffort | null) => void }) {
  const { t, locale } = useI18n();
  const name = (e: AiEffort) => t(`aiConn.effort.level.${e}` as const);
  const levels = model.efforts ?? [];
  const refused = levels.filter((l) => l.state === 'refused');
  const offered = levels.filter((l) => l.state !== 'refused');
  const chosen = levels.find((l) => l.level === model.effort);
  const hint = (text: string) => (
    <p className="cc-field__hint" style={{ margin: 0 }}>
      {text}
    </p>
  );
  if (!model.efforts) return <div className="cc-ai-effort">{hint(t(model.testedAt === null ? 'aiConn.effort.testFirst' : 'aiConn.effort.unknown'))}</div>;
  if (!offered.length && !model.effort) return <div className="cc-ai-effort">{hint(t('aiConn.effort.none'))}</div>;
  return (
    <div className="cc-ai-effort">
      <Select
        label={t('aiConn.effort.label', { model: model.name })}
        describedBy={helpId}
        value={model.effort ?? ''}
        onChange={(v) => onChange(v ? (v as AiEffort) : null)}
        items={[
          { id: '', label: t('aiConn.effort.default') },
          ...levels
            // A refused level is not offered; the chosen one stays visible so the select tells the truth.
            .filter((l) => l.state !== 'refused' || l.level === model.effort)
            .map((l) => ({ id: l.level, label: l.state === 'untried' ? t('aiConn.effort.untried', { level: name(l.level) }) : l.state === 'refused' ? t('aiConn.effort.refused', { level: name(l.level) }) : name(l.level) })),
        ]}
      />
      {chosen?.state === 'refused' ? <Alert kind="warning">{t('aiConn.effort.chosenRefused')}</Alert> : null}
      {offered.some((l) => l.state === 'untried') ? hint(t('aiConn.effort.untriedHelp')) : null}
      {refused.length ? hint(t('aiConn.effort.refusedList', { levels: new Intl.ListFormat(locale === 'tr' ? 'tr-TR' : 'en-GB').format(refused.map((l) => name(l.level))) })) : null}
    </div>
  );
}
function keyText(t: T, c: C.AiConnectionView) {
  if (!c.hasSecret) return SECRET_REQUIRED.includes(c.type) ? t('aiConn.key.none') : t('aiConn.key.notNeeded');
  return c.secretSource === 'oauth' ? t('aiConn.key.oauth') : t('aiConn.key.pasted');
}

/** One press that waits for the proof (D-357): what the dialog says and what it runs. */
interface Asking {
  title: string;
  /** What was chosen, above the field. */
  detail?: string;
  action: string;
  busyText?: string;
  run: (given: ProofForm['given']) => Promise<void>;
  onFailed: (err: unknown) => void;
}

function ConnectionsList({ scope, rows, chatgptAvailable, needs = 'none' }: { scope: Scope; rows: C.AiConnectionView[]; chatgptAvailable: boolean; needs?: Proof }) {
  const { t, locale } = useI18n();
  const run = useRun();
  const qc = useQueryClient();
  const api = apiOf(scope);
  const [editing, setEditing] = useState<C.AiConnectionView | null>(null);
  const [testing, setTesting] = useState<string | null>(null);
  const [result, setResult] = useState<{ text: string; ok: boolean } | null>(null);
  const [asking, setAsking] = useState<Asking | null>(null);
  const failed = (err: unknown) => showToast({ message: errorText(t, err), kind: 'error' });
  const n = (x: number) => fmtNumber(locale, x);
  const helpId = useId();
  // Levels chosen here and not yet in the loaded list (D-358): shown at once, and the select is never disabled, so
  // the keyboard stays on it. One save at a time per model; a choice made meanwhile is sent after it, so the last one wins.
  const [chosen, setChosen] = useState<Record<string, AiEffort | null>>({});
  const saves = useRef(new Map<string, { want: AiEffort | null }>());
  const setEffort = async (c: C.AiConnectionView, model: string, level: AiEffort | null) => {
    if (needs !== 'none')
      return setAsking({
        title: t('aiConn.effort.label', { model }),
        detail: level === null ? t('aiConn.effort.default') : t(`aiConn.effort.level.${level}` as const),
        action: t('aiConn.form.save'),
        run: async (given) => {
          await call(api.update, { connectionId: c.id, effort: { model, level }, ...given });
          showToast({ message: t('aiConn.effort.saved'), kind: 'success' });
          await qc.invalidateQueries({ queryKey: api.key });
        },
        onFailed: (err) => {
          failed(err);
          // Another tab's test may have marked the level as refused.
          void qc.invalidateQueries({ queryKey: api.key });
        },
      });
    const key = `${c.id}/${model}`;
    setChosen((x) => ({ ...x, [key]: level }));
    const running = saves.current.get(key);
    if (running) {
      running.want = level;
      return;
    }
    const job = { want: level };
    saves.current.set(key, job);
    let sent: AiEffort | null;
    do {
      sent = job.want;
      let failed: unknown = null;
      try {
        await call(api.update, { connectionId: c.id, effort: { model, level: sent } } as never);
      } catch (err) {
        failed = err ?? new Error('failed');
      }
      if (job.want !== sent) continue;
      showToast(failed ? { message: errorText(t, failed), kind: 'error' } : { message: t('aiConn.effort.saved'), kind: 'success' });
      // Also after a failure: another tab's test may have marked the level as refused.
      await qc.invalidateQueries({ queryKey: api.key });
    } while (job.want !== sent);
    saves.current.delete(key);
    // The loaded list tells from here: the saved level, or after a failure the stored one.
    setChosen(({ [key]: _, ...rest }) => rest);
  };
  const test = async (c: C.AiConnectionView, model: string) => {
    if (needs !== 'none') {
      setResult(null);
      return setAsking({
        title: t('aiConn.test', { model }),
        action: t('aiConn.test', { model }),
        busyText: t('aiConn.testing'),
        run: async (given) => {
          const r = await call(api.test, { connectionId: c.id, model, ...given });
          setResult({ text: testResultText(t, model, r), ok: r.ok });
          void qc.invalidateQueries({ queryKey: api.key });
        },
        onFailed: (err) => setResult({ text: errorText(t, err), ok: false }),
      });
    }
    setTesting(`${c.id}/${model}`);
    setResult(null);
    try {
      const r = await call(api.test, { connectionId: c.id, model });
      setResult({ text: testResultText(t, model, r), ok: r.ok });
      void qc.invalidateQueries({ queryKey: api.key });
    } catch (err) {
      setResult({ text: errorText(t, err), ok: false });
    } finally {
      setTesting(null);
    }
  };
  // Theme pictures (S60): school connections of a type that makes pictures only.
  const testPictures = async (c: C.AiConnectionView, model: string) => {
    setTesting(`${c.id}/${model}/pictures`);
    setResult(null);
    try {
      const r = await call(C.testAiConnectionPictures, { connectionId: c.id, model });
      setResult({ text: pictureTestText(t, model, r), ok: r.ok });
      void qc.invalidateQueries({ queryKey: api.key });
    } catch (err) {
      setResult({ text: errorText(t, err), ok: false });
    } finally {
      setTesting(null);
    }
  };
  const pictures = (r: C.AiConnectionView) => scope === 'school' && PICTURE_TYPES.includes(r.type);
  const signInText = (c: C.AiConnectionView) => (c.type === 'chatgpt' ? t('aiConn.connectChatgpt') : t('aiConn.connectOpenRouter'));
  const signIn = (c: C.AiConnectionView) => {
    const go = async (given: ProofForm['given']) => {
      const r = await call(api.oauth, { connectionId: c.id, ...given });
      window.location.assign(r.authorizeUrl);
    };
    if (needs === 'none') return void run(() => go({}));
    setAsking({ title: signInText(c), action: signInText(c), run: go, onFailed: failed });
  };
  return (
    <>
      <DataTable
        stack
        caption={scope === 'school' ? t('aiConn.caption') : t('aiConn.ownCaption')}
        rows={rows}
        rowKey={(r) => r.id}
        emptyText={t('aiConn.noneYet')}
        columns={[
          { key: 'name', header: t('aiConn.col.name'), stackRole: 'title', render: (r) => r.name },
          { key: 'type', header: t('aiConn.col.type'), render: (r) => (r.baseUrl ? `${t(`aiConn.type.${r.type}` as const)} (${r.baseUrl})` : t(`aiConn.type.${r.type}` as const)) },
          {
            key: 'models',
            header: t('aiConn.col.models'),
            render: (r) => (
              <ul className="cc-ai-models">
                {r.models.map((m) => (
                  <li key={m.name}>
                    <code>{m.name}</code> <span className="cc-muted">({modelMark(t, m)})</span>{' '}
                    <Button size="small" isDisabled={testing !== null} onPress={() => void test(r, m.name)}>
                      {testing === `${r.id}/${m.name}` ? t('aiConn.testing') : t('aiConn.test', { model: m.name })}
                    </Button>
                    {pictures(r) ? (
                      <>
                        {' '}
                        <span className="cc-muted">({pictureMark(t, m)})</span>{' '}
                        <Button size="small" isDisabled={testing !== null} onPress={() => void testPictures(r, m.name)}>
                          {testing === `${r.id}/${m.name}/pictures` ? t('aiConn.testing') : t('aiConn.testPictures', { model: m.name })}
                        </Button>
                      </>
                    ) : null}
                    {EFFORTS_OF_TYPE[r.type].length ? <EffortChoice model={`${r.id}/${m.name}` in chosen ? { ...m, effort: chosen[`${r.id}/${m.name}`]! } : m} helpId={helpId} onChange={(level) => void setEffort(r, m.name, level)} /> : null}
                  </li>
                ))}
              </ul>
            ),
          },
          { key: 'key', header: t('aiConn.col.key'), render: (r) => keyText(t, r) },
          {
            key: 'limits',
            header: t('aiConn.col.limits'),
            render: (r) =>
              r.monthlyTokenBudget === null && r.dailyMessageLimit === null
                ? t('aiConn.limits.none')
                : [r.monthlyTokenBudget !== null ? t('aiConn.limits.budget', { tokens: n(r.monthlyTokenBudget) }) : null, r.dailyMessageLimit !== null ? t('aiConn.limits.daily', { count: r.dailyMessageLimit }) : null].filter(Boolean).join('; '),
          },
          {
            key: 'usage',
            header: t('aiConn.col.usage'),
            render: (r) =>
              r.usage.monthImages > 0
                ? t('aiConn.usageWithPictures', { messages: n(r.usage.monthMessages), tokens: n(r.usage.monthInputTokens + r.usage.monthOutputTokens), pictures: n(r.usage.monthImages) })
                : t('aiConn.usage', { messages: n(r.usage.monthMessages), tokens: n(r.usage.monthInputTokens + r.usage.monthOutputTokens) }),
          },
          { key: 'status', header: t('aiConn.col.status'), render: (r) => t(`aiConn.status.${r.status}` as const) },
          {
            key: 'actions',
            header: t('common.actions'),
            render: (r) => (
              <div className="cc-ai-actions">
                {OAUTH_TYPES.includes(r.type) && (r.type !== 'chatgpt' || chatgptAvailable) ? (
                  <Button size="small" variant={r.hasSecret ? 'secondary' : 'primary'} onPress={() => signIn(r)}>
                    {signInText(r)}
                  </Button>
                ) : null}
                <Button size="small" onPress={() => setEditing(r)}>
                  {t('aiConn.edit')}
                </Button>
                <InlineConfirmButton
                  size="small"
                  variant="danger-outline"
                  message={t('aiConn.deleteConfirm', { name: r.name })}
                  confirmLabel={t('aiConn.delete')}
                  cancelLabel={t('common.cancel')}
                  onConfirm={() => void run(() => call(api.del, { connectionId: r.id }), { success: t('aiConn.deleted'), invalidate: [api.key] })}
                >
                  {t('aiConn.delete')}
                </InlineConfirmButton>
              </div>
            ),
          },
        ]}
      />
      {rows.length ? (
        <p id={helpId} className="cc-field__hint" style={{ margin: 0 }}>
          {t('aiConn.effort.help')}
        </p>
      ) : null}
      <p role="status" className="cc-ai-test" data-testid="ai-conn-test-result">
        {result?.text ?? ''}
      </p>
      {editing ? <ConnectionForm key={editing.id} scope={scope} editing={editing} isOpen onClose={() => setEditing(null)} chatgptAvailable={chatgptAvailable} needs={needs} /> : null}
      {asking ? (
        <ProofDialog
          needs={needs}
          title={asking.title}
          action={asking.action}
          {...(asking.busyText ? { busyText: asking.busyText } : {})}
          run={asking.run}
          onFailed={asking.onFailed}
          onRefused={() => void qc.invalidateQueries({ queryKey: api.key })}
          onClose={() => setAsking(null)}
        >
          {asking.detail ? (
            <p>
              <strong>{asking.detail}</strong>
            </p>
          ) : null}
        </ProofDialog>
      ) : null}
    </>
  );
}

function AddButton({ scope, chatgptAvailable, needs = 'none' }: { scope: Scope; chatgptAvailable: boolean; needs?: Proof }) {
  const { t } = useI18n();
  const [open, setOpen] = useState(false);
  const [round, setRound] = useState(0);
  return (
    <>
      <div>
        <Button variant="primary" onPress={() => setOpen(true)} data-testid="ai-conn-add">
          <IconPlus />
          {t('aiConn.add')}
        </Button>
      </div>
      {open ? (
        <ConnectionForm
          key={round}
          scope={scope}
          editing={null}
          isOpen
          onClose={() => {
            setOpen(false);
            setRound((r) => r + 1);
          }}
          chatgptAvailable={chatgptAvailable}
          needs={needs}
        />
      ) : null}
    </>
  );
}

// ---------------------------------------------------------------- Admin → AI tools
function DefaultSettings({ data }: { data: C.AiConnectionsAdmin }) {
  const { t } = useI18n();
  const run = useRun();
  const options = data.connections.flatMap((c) => c.models.map((m) => ({ id: JSON.stringify([c.id, m.name]), label: t('aiConn.settings.option', { name: c.name, model: m.name }) })));
  const current = data.settings.defaultConnectionId && data.settings.defaultModel ? JSON.stringify([data.settings.defaultConnectionId, data.settings.defaultModel]) : '';
  const save = (patch: z.input<typeof C.setAiConnectionSettings.input>) =>
    run(() => call(C.setAiConnectionSettings, patch), { success: t('aiConn.settings.saved'), invalidate: [AI_CONN_ADMIN_KEY] });
  return (
    <div className="cc-stack">
      <h3 className="cc-h3" style={{ margin: 0 }}>
        {t('aiConn.settings.title')}
      </h3>
      <Select
        label={t('aiConn.settings.default')}
        description={t('aiConn.settings.defaultHint')}
        value={current}
        onChange={(v) => {
          if (!v) return void save({ defaultConnectionId: null });
          const [connectionId, model] = JSON.parse(v) as [string, string];
          void save({ defaultConnectionId: connectionId, defaultModel: model });
        }}
        items={[{ id: '', label: t('aiConn.settings.noDefault') }, ...options]}
      />
      <Toggle
        label={t('aiConn.settings.teachersOwn')}
        description={t('aiConn.settings.teachersOwnHint')}
        isSelected={data.settings.teacherConnectionsAllowed}
        onChange={(v) => void save({ teacherConnectionsAllowed: v })}
      />
      {data.personalConnections > 0 ? (
        <p className="cc-muted" style={{ margin: 0 }}>
          {t('aiConn.settings.personalCount', { count: data.personalConnections })}
        </p>
      ) : null}
    </div>
  );
}

const PICTURE_LIMITS = ['pictureMonthlyLimit', 'pictureDailyLimit', 'pictureBuildLimit'] as const;
/** The contract's upper bounds, checked here too so the form names the range instead of a generic error. */
const PICTURE_LIMIT_MAX: Record<(typeof PICTURE_LIMITS)[number], number> = { pictureMonthlyLimit: AI_PICTURES_MONTHLY_MAX, pictureDailyLimit: AI_PICTURES_DAILY_MAX, pictureBuildLimit: AI_PICTURES_BUILD_MAX };

/**
 * Admin → AI tools → Assistant connections → Theme pictures (S60, D-344, THM-9): the school's picture
 * connection, "Teachers may make theme pictures" (off by default) and the picture budgets. Nothing makes
 * a theme picture yet; the note says what is missing before pictures could be made.
 */
export function PictureSettings({ data }: { data: C.AiConnectionsAdmin }) {
  const { t, locale } = useI18n();
  const run = useRun();
  const s = data.settings;
  const [limits, setLimits] = useState(() => Object.fromEntries(PICTURE_LIMITS.map((k) => [k, String(s[k])])) as Record<(typeof PICTURE_LIMITS)[number], string>);
  const [error, setError] = useState<string | null>(null);
  const makers = data.connections.filter((c) => PICTURE_TYPES.includes(c.type));
  const options = makers.flatMap((c) => c.models.map((m) => ({ id: JSON.stringify([c.id, m.name]), label: t('aiConn.pictures.option', { name: c.name, model: m.name, mark: pictureMark(t, m) }) })));
  const current = s.pictureConnectionId && s.pictureModel ? JSON.stringify([s.pictureConnectionId, s.pictureModel]) : '';
  const chosen = data.connections.find((c) => c.id === s.pictureConnectionId);
  const save = (patch: z.input<typeof C.setAiConnectionSettings.input>) => run(() => call(C.setAiConnectionSettings, patch), { success: t('aiConn.settings.saved'), invalidate: [AI_CONN_ADMIN_KEY] });
  const n = (x: number) => fmtNumber(locale, x);
  return (
    <div className="cc-stack" data-testid="ai-pictures">
      <h3 className="cc-h3" style={{ margin: 0 }}>
        {t('aiConn.pictures.title')}
      </h3>
      <p className="cc-muted" style={{ margin: 0 }}>
        {t('aiConn.pictures.intro')}
      </p>
      {data.pictures.ready && chosen && s.pictureModel ? (
        <p style={{ margin: 0 }} role="status" data-testid="ai-pictures-ready">
          {t('aiConn.pictures.ready', { name: chosen.name, model: s.pictureModel })}
        </p>
      ) : (
        // The administrator owns these settings, so this is not an `OffHint` ("an administrator can turn it
        // on"): the same calm look, and the sentence says what to do here.
        <p className="cc-off-hint" role="note" data-testid="ai-pictures-off-hint">
          <IconLock />
          <span>{t(`aiConn.pictures.off.${data.pictures.reason ?? 'noConnection'}` as const)}</span>
        </p>
      )}
      <Select
        label={t('aiConn.pictures.connection')}
        description={makers.length ? t('aiConn.pictures.connectionHint') : t('aiConn.pictures.noMakers')}
        value={current}
        onChange={(v) => {
          if (!v) return void save({ pictureConnectionId: null });
          const [connectionId, model] = JSON.parse(v) as [string, string];
          void save({ pictureConnectionId: connectionId, pictureModel: model });
        }}
        items={[{ id: '', label: t('aiConn.settings.noDefault') }, ...options]}
      />
      <Toggle label={t('aiConn.pictures.teachers')} description={t('aiConn.pictures.teachersHint')} isSelected={s.teacherPicturesAllowed} onChange={(v) => void save({ teacherPicturesAllowed: v })} />
      <form
        className="cc-stack"
        onSubmit={(e) => {
          e.preventDefault();
          setError(null);
          const parsed = PICTURE_LIMITS.map((k) => limitOf(limits[k], PICTURE_LIMIT_MAX[k]));
          if (parsed.some((v) => v === null || v === undefined)) return setError(t('aiConn.pictures.limitInvalid', { month: n(AI_PICTURES_MONTHLY_MAX), other: n(AI_PICTURES_DAILY_MAX) }));
          const [pictureMonthlyLimit, pictureDailyLimit, pictureBuildLimit] = parsed as number[];
          void save({ pictureMonthlyLimit, pictureDailyLimit, pictureBuildLimit });
        }}
      >
        <TextField label={t('aiConn.pictures.monthly')} description={t('aiConn.pictures.monthlyHint', { max: n(AI_PICTURES_MONTHLY_MAX) })} inputMode="numeric" value={limits.pictureMonthlyLimit} onChange={(v) => setLimits((l) => ({ ...l, pictureMonthlyLimit: v }))} />
        <TextField label={t('aiConn.pictures.daily')} description={t('aiConn.pictures.dailyHint', { max: n(AI_PICTURES_DAILY_MAX) })} inputMode="numeric" value={limits.pictureDailyLimit} onChange={(v) => setLimits((l) => ({ ...l, pictureDailyLimit: v }))} />
        <TextField label={t('aiConn.pictures.build')} description={t('aiConn.pictures.buildHint', { max: n(AI_PICTURES_BUILD_MAX) })} inputMode="numeric" value={limits.pictureBuildLimit} onChange={(v) => setLimits((l) => ({ ...l, pictureBuildLimit: v }))} />
        {error ? <Alert>{error}</Alert> : null}
        <div>
          <Button type="submit">{t('aiConn.pictures.saveLimits')}</Button>
        </div>
      </form>
      {s.pictureConnectionId ? (
        <p className="cc-muted" style={{ margin: 0 }} data-testid="ai-pictures-usage">
          {t('aiConn.pictures.usage', { count: n(data.pictures.monthImages), limit: n(s.pictureMonthlyLimit) })}
        </p>
      ) : null}
    </div>
  );
}

/** Admin → AI tools → Assistant connections (S19a, D-179). */
export function AiConnectionsAdminSection() {
  const { t, locale } = useI18n();
  const q = useQuery({ queryKey: AI_CONN_ADMIN_KEY, queryFn: () => call(C.aiConnectionsAdmin, {}) });
  const data = q.data;
  return (
    <section className="cc-card cc-stack" aria-labelledby="ai-conn-title" data-testid="ai-connections">
      <h2 id="ai-conn-title" className="cc-h2">
        {t('aiConn.title')}
      </h2>
      <p className="cc-muted" style={{ margin: 0 }}>
        {t('aiConn.intro')}
      </p>
      <p style={{ margin: 0 }} data-testid="ai-conn-not-yet">
        {t('aiConn.notYet')}
      </p>
      {q.error ? <Alert>{errorText(t, q.error)}</Alert> : null}
      {data ? (
        <>
          <AddButton scope="school" chatgptAvailable={data.chatgptAvailable} />
          <ConnectionsList scope="school" rows={data.connections} chatgptAvailable={data.chatgptAvailable} />
          <DefaultSettings data={data} />
          <PictureSettings data={data} />
          <div className="cc-stack">
            <h3 className="cc-h3" style={{ margin: 0 }}>
              {t('aiConn.chatgpt.title')}
            </h3>
            <p style={{ margin: 0 }}>{data.chatgptAvailable ? t('aiConn.chatgpt.on') : t('aiConn.chatgpt.off')}</p>
            {data.chatgptAvailable ? null : (
              <div>
                <Link to="/help" search={{ guide: 'admin', lang: locale }}>
                  {t('aiConn.chatgpt.howToApply')}
                </Link>
              </div>
            )}
          </div>
          <div>
            <Link to="/help" search={{ guide: 'admin', lang: locale }}>
              {t('aiConn.guideLink')}
            </Link>
          </div>
        </>
      ) : null}
    </section>
  );
}

// ---------------------------------------------------------------- Profile (teachers)
/** Profile → My assistant connections (teachers; S19a, D-179). */
export function OwnAiConnectionsSection() {
  const { t } = useI18n();
  const q = useQuery({ queryKey: AI_CONN_OWN_KEY, queryFn: () => call(C.ownAiConnections, {}) });
  const data = q.data;
  return (
    <section className="cc-card cc-stack" aria-labelledby="ai-own-title" data-testid="ai-own-connections">
      <h2 id="ai-own-title" className="cc-h2">
        {t('aiConn.own.title')}
      </h2>
      <p style={{ margin: 0 }} data-testid="ai-conn-not-yet">
        {t('aiConn.notYet')}
      </p>
      {q.error ? <Alert>{errorText(t, q.error)}</Alert> : null}
      {data ? (
        <>
          <p className="cc-muted" style={{ margin: 0 }}>
            {data.schoolDefault ? t('aiConn.own.schoolDefault', { name: data.schoolDefault.name, model: data.schoolDefault.model }) : t('aiConn.own.noSchoolDefault')}
          </p>
          {data.allowed ? (
            <>
              <p className="cc-muted" style={{ margin: 0 }}>
                {t('aiConn.own.intro')}
              </p>
              <AddButton scope="personal" chatgptAvailable={data.chatgptAvailable} needs={data.proof} />
            </>
          ) : (
            <OffHint who="adminAi" testId="ai-own-off-hint">
              {t('aiConn.own.off')}
            </OffHint>
          )}
          {data.allowed || data.connections.length ? <ConnectionsList scope="personal" rows={data.connections} chatgptAvailable={data.chatgptAvailable} needs={data.proof} /> : null}
        </>
      ) : null}
    </section>
  );
}

// ---------------------------------------------------------------- the provider's return
/**
 * `/ai-connections/return?state=…&code=…`: the address bar is cleared at once and the code is used
 * only by a POST after the button press (a GET never consumes it). Behind the PIN lock in classroom
 * mode (`ConsentGate`).
 */
export function AiConnectionReturnPage({ state, code }: { state?: string | undefined; code?: string | undefined }) {
  const { t } = useI18n();
  const [params] = useState(() => {
    if (typeof window !== 'undefined' && window.location.search) window.history.replaceState(null, '', window.location.pathname);
    return state && code ? { state, code } : null;
  });
  const [done, setDone] = useState<{ name: string; scope: 'school' | 'personal' } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const back =
    done?.scope === 'personal' ? (
      <Link to="/teacher/$page" params={{ page: 'profile' }}>
        {t('aiConn.return.back')}
      </Link>
    ) : (
      <Link to="/admin/ai-tools">{t('aiConn.return.back')}</Link>
    );
  return (
    <ConsentGate>
      <main className="cc-page cc-stack cc-ai-return" data-testid="ai-conn-return">
        <h1 className="cc-h1">{t('aiConn.return.title')}</h1>
        {!params ? (
          <Alert kind="warning">{t('aiConn.return.missing')}</Alert>
        ) : done ? (
          <>
            <Alert kind="success">{t('aiConn.return.done', { name: done.name })}</Alert>
            <div>{back}</div>
          </>
        ) : (
          <>
            <p>{t('aiConn.return.intro')}</p>
            {error ? <Alert>{error}</Alert> : null}
            <div>
              <Button
                variant="primary"
                isDisabled={busy}
                onPress={async () => {
                  setBusy(true);
                  setError(null);
                  try {
                    const r = await call(C.finishAiConnectionOAuth, params);
                    setDone({ name: r.name, scope: r.scope });
                  } catch (err) {
                    setError(errorText(t, err));
                  } finally {
                    setBusy(false);
                  }
                }}
              >
                {t('aiConn.return.finish')}
              </Button>
            </div>
          </>
        )}
      </main>
    </ConsentGate>
  );
}
