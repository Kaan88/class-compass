/**
 * Feedback components: Toaster/UndoToast (UX-9), SaveStateBadge (UX-10), NeedsAttentionTray (UX-11),
 * EmptyState.
 */
import { useCallback, useEffect, useLayoutEffect, useRef, useState, type ReactNode, type RefObject } from 'react';
import { useI18n } from '../lib/i18n.tsx';
import type { OutboxOp } from '../lib/outbox.ts';
import { isRetryable, needsEndReview, needsUnlock, saveStateOf, type SaveState } from '../lib/outbox.ts';
import { commandErrorText } from '../lib/errors.ts';
import { getOutbox, useOutboxStatus } from '../lib/outbox-client.ts';
import { dismissToast, useToasts, type Toast } from '../lib/toast.ts';
import { Button } from './Button.tsx';
import { InlineConfirmButton } from './InlineConfirm.tsx';
import { IconAlert, IconCheck, IconCloudOff, IconSync, IconUndo, IconX } from './icons.tsx';
import { ThemeIllustration } from './Mascot.tsx';

function ToastView({ toast }: { toast: Toast }) {
  const { t } = useI18n();
  const [left, setLeft] = useState(Math.ceil(toast.durationMs / 1000));
  useEffect(() => {
    if (!toast.undo) return;
    const h = setInterval(() => setLeft(Math.max(0, Math.ceil((toast.createdAt + toast.durationMs - Date.now()) / 1000))), 500);
    return () => clearInterval(h);
  }, [toast]);
  return (
    <div className="cc-toast" data-kind={toast.kind} data-undo={toast.undo ? '' : undefined} data-testid="toast" data-cc-solid="">
      {toast.kind === 'error' ? <IconAlert /> : toast.kind === 'success' ? <IconCheck /> : null}
      <span className="cc-toast__msg">{toast.message}</span>
      {toast.undo ? (
        <>
          <span className="cc-toast__timer" aria-hidden="true">
            {t('toast.secondsLeft', { count: left })}
          </span>
          <Button
            size="small"
            onPress={async () => {
              dismissToast(toast.id);
              await toast.undo?.();
            }}
          >
            <IconUndo />
            {t('common.undo')}
          </Button>
        </>
      ) : null}
      <Button size="small" variant="ghost" aria-label={t('common.close')} onPress={() => dismissToast(toast.id)}>
        <IconX />
      </Button>
    </div>
  );
}

/** Space kept between a note and the top of the classroom board's dock (CSS pixels). */
const DOCK_GAP_PX = 8;

/**
 * S21b (D-174): on the classroom board the notes stand just above the dock, measured, so they never
 * cover a dock button or End lesson whatever the dock's height (it wraps into several rows on a
 * tablet, the text size and the screen-sized root font change it). Only while a note is shown: the
 * dock row is found again when the board mounts or changes (mutations), and followed on resize and
 * scroll. The clearance is written straight on the toaster (a CSS variable, no React render), so the
 * note moves before the next paint. Without a dock in view the CSS placement applies unchanged.
 */
export function useAboveDock(ref: RefObject<HTMLElement | null>, active: boolean) {
  useLayoutEffect(() => {
    const el = ref.current;
    if (!active || !el) return;
    let observed: Element | null = null;
    const ro = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(() => measure());
    const clear = () => {
      el.removeAttribute('data-above-dock');
      el.style.removeProperty('--cc-dock-clear');
    };
    const measure = () => {
      const dock = document.querySelector('.cc-dock');
      const target = dock?.closest('[data-dock-row]') ?? dock;
      if (target !== observed) {
        if (observed) ro?.unobserve(observed);
        if (target) ro?.observe(target);
        observed = target ?? null;
      }
      const r = target?.getBoundingClientRect();
      const vh = window.innerHeight;
      // Only a dock in the lower part of the screen: a note is never pushed off the top.
      if (!r || r.height === 0 || r.top >= vh || r.bottom <= 0 || r.top < vh * 0.3) return clear();
      el.setAttribute('data-above-dock', '');
      el.style.setProperty('--cc-dock-clear', `${Math.ceil(vh - r.top + DOCK_GAP_PX)}px`);
    };
    measure();
    const mo = new MutationObserver(measure);
    mo.observe(document.body, { childList: true, subtree: true });
    window.addEventListener('resize', measure);
    window.addEventListener('scroll', measure, { passive: true, capture: true });
    return () => {
      mo.disconnect();
      ro?.disconnect();
      window.removeEventListener('resize', measure);
      window.removeEventListener('scroll', measure, { capture: true });
      clear();
    };
  }, [ref, active]);
}

/** Mount once at the root. Polite live region so screen readers hear confirmations. */
export function Toaster() {
  const toasts = useToasts();
  const ref = useRef<HTMLDivElement>(null);
  useAboveDock(ref, toasts.length > 0);
  return (
    <div ref={ref} className="cc-toaster" role="status" aria-live="polite">
      {toasts.map((t) => (
        <ToastView key={t.id} toast={t} />
      ))}
    </div>
  );
}

/** Saving / saved / offline (n waiting) / error — icon + text, never colour only (UX-10). */
export function SaveStateBadge({ state }: { state: SaveState }) {
  const { t } = useI18n();
  const kind = state.kind === 'idle' ? 'saved' : state.kind;
  const icon = kind === 'saving' ? <IconSync /> : kind === 'saved' ? <IconCheck /> : kind === 'offline' ? <IconCloudOff /> : <IconAlert />;
  const text =
    state.kind === 'saving'
      ? t('save.saving')
      : state.kind === 'offline'
        ? t('save.offline', { count: state.count })
        : state.kind === 'error'
          ? t('save.error')
          : t('save.saved');
  return (
    <span className="cc-save" data-state={kind} role="status" aria-live="polite">
      {icon}
      <span>{text}</span>
    </span>
  );
}

/** SaveStateBadge bound to the app's command outbox. */
export function OutboxSaveBadge() {
  const status = useOutboxStatus();
  return <SaveStateBadge state={saveStateOf(status)} />;
}

export interface AttentionItem {
  id: string;
  title: string;
  detail: string;
  /** False when re-sending could apply the action twice: only Dismiss is offered. */
  canRetry?: boolean;
  retryLabel?: string | undefined;
  /** Set when the entry holds what somebody typed: removing it is a deletion, named so and asked first (D-356). */
  remove?: RemoveWords | undefined;
}
export interface RemoveWords {
  label: string;
  question: string;
  cancel: string;
}

/** Commands the server refused; never silently dropped (UX-11). */
export function NeedsAttentionTray({ items, onRetry, onDismiss, explain }: { items: AttentionItem[]; onRetry: (id: string) => void; onDismiss: (id: string) => void; explain?: string | undefined }) {
  const { t } = useI18n();
  if (items.length === 0) return null;
  return (
    <section className="cc-card cc-stack" aria-labelledby="cc-attention-title" role="region" data-cc-solid="">
      <h2 id="cc-attention-title" className="cc-h2 cc-row">
        <IconAlert />
        {t('attention.title', { count: items.length })}
      </h2>
      <p className="cc-muted">{explain ?? t('attention.explain')}</p>
      <ul className="cc-stack" style={{ listStyle: 'none', padding: 0, margin: 0 }}>
        {items.map((i) => (
          <AttentionEntry key={i.id} item={i} onRetry={onRetry} onDismiss={onDismiss} />
        ))}
      </ul>
    </section>
  );
}

function AttentionEntry({ item: i, onRetry, onDismiss }: { item: AttentionItem; onRetry: (id: string) => void; onDismiss: (id: string) => void }) {
  const { t } = useI18n();
  /** The delete question is open or was answered Yes: no Try again, which would slide under a second tap and send instead (D-356). */
  const [removing, setRemoving] = useState(false);
  return (
    <li className="cc-row cc-alert cc-alert--danger">
      {/* S48 (D-286): the words keep at least 12rem before the buttons go under them. */}
      <div className="cc-alert__text">
        <div>{i.title}</div>
        <div className="cc-muted">{i.detail}</div>
      </div>
      {i.canRetry === false || removing ? null : (
        <Button size="small" variant="primary" onPress={() => onRetry(i.id)}>
          {i.retryLabel ?? t('attention.retry')}
        </Button>
      )}
      {i.remove ? (
        <InlineConfirmButton size="small" guarded onAsking={setRemoving} message={i.remove.question} confirmLabel={i.remove.label} cancelLabel={i.remove.cancel} onConfirm={() => onDismiss(i.id)}>
          {i.remove.label}
        </InlineConfirmButton>
      ) : (
        <Button size="small" onPress={() => onDismiss(i.id)}>
          {t('attention.dismiss')}
        </Button>
      )}
    </li>
  );
}

/** Command types register a human description here (S5+); unknown types get a generic label. */
const describers = new Map<string, (op: OutboxOp) => string>();
export function registerCommandDescription(type: string, fn: (op: OutboxOp) => string) {
  describers.set(type, fn);
}

/**
 * NeedsAttentionTray bound to the outbox's rejected commands. It names the class and the action, never what the
 * command holds. A command refused because the teacher area was locked (`needsUnlock`, D-356) is never here on
 * the classroom screen, where it cannot be sent and anybody could delete it (`OutboxLockedNote` instead). The
 * teacher area shows it (`lockedText`) and opts into review-only end refusals (`retryLabel`). `remove`: the words for deleting a command
 * that holds typed answers.
 */
export function OutboxAttentionTray({
  only,
  describe,
  lockedText,
  explain,
  remove,
  retryLabel,
  reviewText,
  onRetry = (id) => void getOutbox().retry(id),
}: {
  only?: (op: OutboxOp) => boolean;
  describe?: (op: OutboxOp) => string;
  lockedText?: string;
  explain?: string;
  remove?: (op: OutboxOp) => RemoveWords | undefined;
  retryLabel?: (op: OutboxOp) => string | undefined;
  reviewText?: string;
  onRetry?: (opId: string) => void;
} = {}) {
  const { t } = useI18n();
  const status = useOutboxStatus();
  const items = status.rejected
    .filter((op) => (!only || only(op)) && (lockedText !== undefined || !needsUnlock(op)) && (!needsEndReview(op) || retryLabel?.(op)))
    .map((op) => ({
      id: op.opId,
      title: (describe ?? describers.get(op.type))?.(op) ?? t('attention.unknownAction', { type: op.type }),
      detail: needsEndReview(op) ? (reviewText ?? t('save.error')) : needsUnlock(op) && lockedText ? lockedText : commandErrorText(t, op.error),
      canRetry: isRetryable(op),
      retryLabel: retryLabel?.(op),
      remove: remove?.(op),
    }));
  return <NeedsAttentionTray items={items} explain={explain} onRetry={onRetry} onDismiss={(id) => void getOutbox().dismiss(id)} />;
}

/** The classroom screen's one calm line about ends that need the teacher: nothing to press, nothing private (D-356). */
export function OutboxLockedNote({ text }: { text: string }) {
  const status = useOutboxStatus();
  if (!status.rejected.some((op) => needsUnlock(op) || needsEndReview(op))) return null;
  return (
    <p className="cc-offline-note" role="status" data-testid="outbox-locked-note" data-cc-solid="">
      <IconAlert />
      <span>{text}</span>
    </p>
  );
}

export function EmptyState({ title, body, action, mascot = true }: { title: string; body?: ReactNode; action?: ReactNode; mascot?: boolean }) {
  return (
    <div className="cc-card cc-stack" style={{ alignItems: 'center', textAlign: 'center' }} data-cc-solid="">
      {mascot ? <ThemeIllustration name="emptyState" width={180} /> : null}
      <h2 className="cc-h2">{title}</h2>
      {body ? <div className="cc-muted">{body}</div> : null}
      {action}
    </div>
  );
}

/** What a button pressed too early said (S47, D-267), with a count so saying it again is announced again. */
export interface Missing {
  text: string;
  n: number;
}

/** State for `MissingLine`: `say(text)` shows (and announces) the line, also the same line again; `say(null)` clears it. */
export function useMissing(): [Missing | null, (text: string | null) => void] {
  const [missing, setMissing] = useState<Missing | null>(null);
  const say = useCallback((text: string | null) => setMissing((m) => (text === null ? null : { text, n: (m?.n ?? 0) + 1 })), []);
  return [missing, say];
}

/**
 * "Say what is missing" (S47, D-267; S47 review): a warning line in a live region that is always on the
 * page (hidden while empty), so a screen reader announces the line when it appears. A region inserted
 * already holding its text is not reliably announced, and focus stays on the pressed button. The text
 * is keyed by its count, so pressing again announces it again.
 */
export function MissingLine({ missing }: { missing: Missing | null }) {
  return (
    <div className={missing ? 'cc-alert cc-alert--warning' : 'cc-visually-hidden'} role="status" aria-atomic="true" data-testid="missing-line">
      {missing ? (
        <>
          <IconAlert />
          <div key={missing.n}>{missing.text}</div>
        </>
      ) : null}
    </div>
  );
}

/** Inline alert box with an icon (errors, warnings, confirmations). */
export function Alert({ kind = 'danger', children }: { kind?: 'danger' | 'warning' | 'success'; children: ReactNode }) {
  return (
    <div className={`cc-alert cc-alert--${kind}`} role={kind === 'danger' ? 'alert' : 'status'}>
      {kind === 'success' ? <IconCheck /> : <IconAlert />}
      <div>{children}</div>
    </div>
  );
}
