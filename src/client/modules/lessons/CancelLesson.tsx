/**
 * "Cancel this lesson" (D-360): the button in End Lesson that takes back a lesson started by mistake, what waits on an
 * offline device, and what a device with End Lesson open shows when the lesson was cancelled somewhere else.
 *
 * The server decides (`lesson.cancel` in lessons/cancel.ts) and says in the lesson state until when cancelling is
 * offered and which kinds of records rule it out. This is a class display: the reason is a kind ("points"), never a
 * name, a number or whose it was.
 */
import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import type { CancelLessonResult, LessonState } from '../../../shared/contracts/lessons.ts';
import { hasMessage, type MessageKey } from '../../../shared/i18n/index.ts';
import { useI18n } from '../../lib/i18n.tsx';
import { getOutbox, useOutboxStatus } from '../../lib/outbox-client.ts';
import { showToast } from '../../lib/toast.ts';
import { Button } from '../../ui/Button.tsx';
import { Alert } from '../../ui/Feedback.tsx';
import { IconCloudOff, IconPrev, IconStop, IconSync } from '../../ui/icons.tsx';
import { InlineConfirmButton } from '../../ui/InlineConfirm.tsx';
import type { ClassroomContext } from '../registry.ts';
import { classLabel } from './labels.ts';
import { awaitCommand, awaitOrQueued, dropLesson, sendLessonCommand, serverNow } from './lessonClient.ts';

/** The lesson is gone: the board forgets it at once and the class hears it in one calm note. */
function cancelled(t: ReturnType<typeof useI18n>['t'], context: Pick<ClassroomContext, 'id'>, label: string, lessonId: string, result: unknown) {
  dropLesson(context.id, lessonId);
  const kept = (result as CancelLessonResult | null)?.attendanceKept ?? 0;
  showToast({ message: t(kept ? 'lesson.toast.cancelledKept' : 'lesson.toast.cancelled', { cls: label }), kind: 'success', scope: 'classroom', ...(kept ? { durationMs: 8000 } : {}) });
}

/** The time offered is over, by the server's clock (a lesson state that is not polled anew does not say so itself). */
function usePassed(until: number | undefined): boolean {
  const [now, setNow] = useState(() => serverNow());
  useEffect(() => {
    if (until === undefined) return;
    setNow(serverNow());
    const id = window.setTimeout(() => setNow(serverNow()), Math.max(0, until - serverNow()) + 50);
    return () => window.clearTimeout(id);
  }, [until]);
  return until === undefined || now >= until;
}

/** The button with its question, or why the lesson cannot be cancelled; nothing once the first minutes are over. */
export function CancelLessonRow({
  context,
  lesson,
  isDisabled,
  attendanceOn,
  focusHeading,
  onSending,
  onCancelled,
  onQueued,
}: {
  context: Pick<ClassroomContext, 'id' | 'className' | 'subjectName'>;
  lesson: LessonState;
  isDisabled: boolean;
  attendanceOn: boolean;
  focusHeading: () => void;
  /** The cancel is on its way: nothing else in End Lesson can be pressed meanwhile. */
  onSending: (sending: boolean) => void;
  onCancelled: () => void;
  /** It could not be sent now and waits in the outbox (D-190). */
  onQueued: () => void;
}) {
  const { t, locale } = useI18n();
  // (An older server, or a copy of the lesson it made, says nothing: not offered.)
  const state = lesson.cancel ?? null;
  const passed = usePassed(state?.until);
  const [asking, setAsking] = useState(false);
  const [sending, setSending] = useState(false);
  const [refused, setRefused] = useState<{ reason: string; opId: string | null } | null>(null);
  const row = useRef<HTMLDivElement>(null);
  const alert = useRef<HTMLDivElement>(null);
  const lastFocus = useRef<EventTarget | null>(null);
  useLayoutEffect(() => {
    // Dismiss only once this row actually shows the reason. If the teacher left, the tray owns it.
    if (!refused || !alert.current) return;
    alert.current.scrollIntoView?.({ block: 'nearest' });
    if (refused.opId) void getOutbox().dismiss(refused.opId).catch(() => undefined);
  }, [refused]);
  useLayoutEffect(() => {
    // An update can remove a focused button (time's up or a new record on another device).
    // Do not touch focus if the teacher has moved it to another control meanwhile.
    if (lastFocus.current instanceof HTMLElement && !lastFocus.current.isConnected && document.activeElement === document.body) {
      lastFocus.current = null;
      focusHeading();
    }
  });

  const send = async () => {
    if (row.current?.contains(document.activeElement)) focusHeading();
    setAsking(false);
    setSending(true);
    setRefused(null);
    onSending(true);
    let opId: string | null = null;
    try {
      opId = await sendLessonCommand('lesson.cancel', { contextId: context.id, lessonId: lesson.id });
      const outcome = await awaitOrQueued(opId);
      if (outcome.queued) return onQueued();
      cancelled(t, context, classLabel(context, locale), lesson.id, outcome.result);
      onCancelled();
    } catch (err) {
      if (!row.current) return;
      setRefused({ reason: err instanceof Error ? err.message : 'REJECTED', opId });
      setSending(false);
      onSending(false);
    }
  };

  const key = refused?.reason;
  const reason = key === undefined ? null : hasMessage(`error.${key}`) ? t(`error.${key}` as MessageKey) : t('lesson.cancel.failed');
  const blocked = state?.blockedBy ?? [];
  // A question that is open stays open: the server still takes the answer for a minute, and it decides anyway.
  const offered = asking || sending || (state !== null && !passed);
  if (!offered && reason === null) return null;
  return (
    <div
      ref={row}
      className="cc-cancel-lesson"
      data-testid="cancel-lesson"
      onFocusCapture={(event) => { lastFocus.current = event.target; }}
      onBlurCapture={(event) => {
        if (event.relatedTarget && !event.currentTarget.contains(event.relatedTarget)) lastFocus.current = null;
      }}
    >
      {reason ? (
        <div ref={alert}>
          <Alert>{reason}</Alert>
        </div>
      ) : null}
      {!offered || key === 'LESSON_CANCEL_BLOCKED' || key === 'LESSON_CANCEL_TOO_LATE' ? null : blocked.length && !asking && !sending ? (
        <p role="status" className="cc-offline-note" data-testid="cancel-lesson-blocked">
          <IconStop />
          <span>{t('lesson.cancel.blocked', { what: blocked.map((b) => t(`lesson.cancel.block.${b}`)).join(', ') })}</span>
        </p>
      ) : (
        <>
          {asking || sending ? null : <span className="cc-muted">{t('lesson.cancel.hint')}</span>}
          <InlineConfirmButton
            isDisabled={isDisabled || sending}
            guarded
            message={t('lesson.cancel.question')}
            detail={attendanceOn ? t('lesson.cancel.attendance') : undefined}
            confirmLabel={t('lesson.cancel.yes')}
            cancelLabel={t('lesson.cancel.no')}
            onAsking={(open) => {
              if (!open && passed && row.current?.contains(document.activeElement)) focusHeading();
              setAsking(open);
            }}
            onConfirm={() => void send()}
          >
            <IconStop />
            {t('lesson.cancel.button')}
          </InlineConfirmButton>
          {sending ? (
            <p role="status" className="cc-muted">
              {t('lesson.cancel.sending')}
            </p>
          ) : null}
        </>
      )}
    </div>
  );
}

/**
 * A cancel that waits in the outbox (D-190): this device is offline. Shown instead of the board, because anything done
 * there would be refused once the cancel is sent. The server decides when it arrives: refused then (too late, or another
 * device recorded something), the lesson goes on and "Needs attention" says why. Offline it can be taken back.
 */
export function QueuedCancelCard({ context, opId, lessonId, onCancelled, onTakingBack }: {
  context: ClassroomContext;
  opId: string;
  lessonId: string;
  onCancelled: (restoreFocus: boolean) => void;
  onTakingBack?: (restoreFocus: boolean) => void;
}) {
  const { t, locale } = useI18n();
  const label = classLabel(context, locale);
  const status = useOutboxStatus();
  const [takingBack, setTakingBack] = useState(false);
  const heading = useRef<HTMLHeadingElement>(null);
  const takeBack = useRef<HTMLDivElement>(null);
  const hadButtonFocus = useRef(false);
  const canTakeBack = !status.online && !status.sending;
  useLayoutEffect(() => {
    if (!canTakeBack && hadButtonFocus.current && document.activeElement === document.body) heading.current?.focus();
    if (!canTakeBack) hadButtonFocus.current = false;
  }, [canTakeBack]);
  useEffect(() => {
    let live = true;
    awaitCommand(opId).then(
      (result) => {
        if (!live) return;
        onCancelled(document.activeElement === heading.current);
        cancelled(t, context, label, lessonId, result);
      },
      () => undefined,
    );
    return () => {
      live = false;
    };
    // Followed once per queued command (the label and handler of the first render).
  }, [opId]);
  return (
    <section className="cc-card cc-stack cc-queued-start" data-testid="queued-cancel" aria-labelledby="cc-queued-cancel-title" data-cc-solid="">
      <h2 id="cc-queued-cancel-title" className="cc-h2 cc-row" ref={heading} tabIndex={-1}>
        {status.online ? <IconSync /> : <IconCloudOff />}
        {t('lesson.queuedCancel.title', { cls: label })}
      </h2>
      <p role="status">{t(status.online ? 'lesson.queuedCancel.sending' : 'lesson.queuedCancel.offline')}</p>
      {canTakeBack ? (
        <div
          ref={takeBack}
          onFocusCapture={() => { hadButtonFocus.current = true; }}
          onBlurCapture={(event) => { if (event.relatedTarget) hadButtonFocus.current = false; }}
        >
          <Button
            isDisabled={takingBack}
            onPress={() => {
              const restoreFocus = takeBack.current?.contains(document.activeElement) ?? false;
              if (restoreFocus) heading.current?.focus();
              setTakingBack(true);
              void getOutbox().dismiss(opId).then(
                () => onTakingBack?.(restoreFocus),
                () => setTakingBack(false),
              );
            }}
          >
            <IconPrev />
            {t('lesson.queuedCancel.takeBack')}
          </Button>
        </div>
      ) : null}
    </section>
  );
}

/** End Lesson was open here while the lesson was cancelled on another device: nothing is left to save. */
export function CancelledElsewhereCard({ onDone }: { onDone: (restoreFocus: boolean) => void }) {
  const { t } = useI18n();
  const heading = useRef<HTMLHeadingElement>(null);
  useLayoutEffect(() => {
    if (document.activeElement === document.body) heading.current?.focus();
  }, []);
  return (
    <section className="cc-card cc-stack" data-testid="cancelled-elsewhere" aria-labelledby="cc-cancelled-title" data-cc-solid="">
      <h2 id="cc-cancelled-title" className="cc-h2" ref={heading} tabIndex={-1}>
        {t('lesson.cancelledElsewhere.title')}
      </h2>
      <p>{t('lesson.cancelledElsewhere.body')}</p>
      <div>
        <Button size="big" variant="primary" onPress={() => onDone(document.activeElement !== document.body)}>
          {t('summary.backToClasses')}
        </Button>
      </div>
    </section>
  );
}
