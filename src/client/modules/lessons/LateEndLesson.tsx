/**
 * Filling in End Lesson for a lesson that ended by itself (S37, D-218; the owner: "it should ask for a
 * day to enter records, then close it"). Opened from the teacher home's notice and from the
 * `lessonAutoEnded` notification (`/teacher?fillIn=<lessonId>`), so it runs in the teacher area, behind
 * the PIN gate, never on the classroom board: nothing reaches a classroom display. The flow is the
 * normal End Lesson (`EndLessonFlow`) with that lesson's own state (`LessonStateOverride`), sent as the
 * normal 'lesson.end' command (the server's `lateEnd`); steps that can no longer be applied are shown
 * as not available. The window (until the end of the next school day) comes from the server; past it
 * the server answers LESSON_FILL_IN_CLOSED and this page says so. A lesson the teacher ended with Finish
 * later (D-356) opens here in the same way, with its teacher part only. While the window is open, a
 * locked save is refused whole (D-230): the answers stay here, with Unlock and save.
 */
import { useQuery } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import * as L from "../../../shared/contracts/lessons.ts";
import type { LessonSummary } from "../../../shared/contracts/lessons.ts";
import { call } from "../../lib/api.ts";
import { errorText } from "../../lib/errors.ts";
import { useI18n } from "../../lib/i18n.tsx";
import { madeOrder } from "../../lib/outbox.ts";
import { getOutbox, useOutboxStatus } from "../../lib/outbox-client.ts";
import { buttonClass } from "../../ui/Button.tsx";
import { Alert } from "../../ui/Feedback.tsx";
import { InlineConfirmButton } from "../../ui/InlineConfirm.tsx";
import { endStepUis } from "../registry.ts";
import {
  draftOfEnds,
  endRefusal,
  EndLessonFlow,
  keptEndRefusal,
  LessonSummaryView,
  type EndDecisions,
  type EndDraft,
  type EndRefusal,
} from "./EndLesson.tsx";
import {
  awaitCommand,
  endRemoveWords,
  LessonStateOverride,
  type LessonQueryData,
} from "./lessonClient.ts";

export const lessonFillInKey = (lessonId: string) =>
  ["sensitive", "lessonFillIn", lessonId] as const;

/** `onSaved`: the lesson was filled in (the caller refreshes its notices). */
export function LateEndLesson({
  lessonId,
  reopenOpId,
  onClose,
  onSaved,
}: {
  lessonId: string;
  reopenOpId?: string | undefined;
  onClose: () => void;
  onSaved: () => void;
}) {
  const { t } = useI18n();
  const reopen = reopenOpId !== undefined;
  const q = useQuery({
    queryKey: reopen ? [...lessonFillInKey(lessonId), "reopen"] : lessonFillInKey(lessonId),
    queryFn: () => call(L.lessonFillIn, { lessonId, ...(reopen ? { reopen: "true" as const } : {}) }),
    retry: false,
    staleTime: Infinity,
  });
  const [draft, setDraft] = useState<EndDraft | null>(null);
  const decisions = useRef<EndDecisions>(new Map());
  const [done, setDone] = useState<{ summary: LessonSummary | null } | null>(
    null,
  );
  /** The save that waits in the outbox (its opId), and why it was refused when it was sent at last. */
  const [queued, setQueued] = useState<{ opId: string; later: boolean } | null>(null);
  const [refused, setRefused] = useState<EndRefusal | null>(null);
  // Earlier saves of this lesson that were refused and are still on this device: the page opens with their
  // answers, so saving here never replaces them by an empty form (D-356). Taken until the teacher's first press.
  const { rejected } = useOutboxStatus();
  const touched = useRef(false);
  const kept = useRef<{ key: string; ids: string[]; draft: EndDraft | null; refusal: EndRefusal | null }>({
    key: "",
    ids: [],
    draft: null,
    refusal: null,
  });
  if (!touched.current) {
    const ends = rejected
      .filter((o) => o.type === "lesson.end" && o.lessonId === lessonId)
      .sort((a, b) => madeOrder(a) - madeOrder(b));
    const failed = ends.find((op) => op.opId === reopenOpId) ?? ends.at(-1);
    kept.current = {
      key: ends.map((o) => o.opId).join(" "),
      ids: ends.map((o) => o.opId),
      draft: draftOfEnds(ends.map((o) => o.payload)),
      refusal: keptEndRefusal(failed),
    };
  }
  const touch = () => {
    touched.current = true;
  };
  const saved = useRef(onSaved);
  saved.current = onSaved;
  // Followed to its end (D-356): a save that was refused later (the screen was locked by then) brings the
  // teacher back to her answers with the reason, instead of staying "saved on this device".
  useEffect(() => {
    if (!queued) return;
    let live = true;
    awaitCommand(queued.opId).then(
      (summary) => {
        if (!live) return;
        saved.current();
        setQueued(null);
        setDone({ summary: summary as LessonSummary | null });
      },
      (err: unknown) => {
        if (!live) return;
        setRefused({ ...endRefusal(err), opId: queued.opId, later: queued.later });
        setQueued(null);
      },
    );
    return () => {
      live = false;
    };
  }, [queued]);
  const d = q.data;
  // Opened by `?fillIn=` (a link from the notice or a notification): focus goes to the flow's heading.
  const box = useRef<HTMLDivElement>(null);
  const showingFlow = Boolean(d) && !done && !queued;
  useLayoutEffect(() => {
    if (!showingFlow) return;
    // After a refused save: at the reason, which stands beside Save.
    const h =
      box.current?.querySelector<HTMLElement>(
        '[data-testid="end-lesson-refused"]',
      ) ?? box.current?.querySelector<HTMLElement>("h2");
    if (!h) return;
    h.tabIndex = -1;
    h.focus();
  }, [showingFlow]);
  // The duties of the day are live commands on a running lesson: not offered here (the thanks is).
  const override = useMemo<(LessonQueryData & { closedReview?: true }) | null>(
    () =>
      d
        ? {
            etag: null,
            ...(d.closedReview ? { closedReview: true as const } : {}),
            data: {
              ...d.state,
              assistant: d.state.assistant
                ? { ...d.state.assistant, responsibilities: [] }
                : null,
            },
          }
        : null,
    [d],
  );
  const back = (
    <div>
      <Link
        to="/teacher"
        search={{}}
        className={buttonClass("secondary")}
        onClick={onClose}
      >
        {t("lessonFillIn.back")}
      </Link>
    </div>
  );
  if (q.isError) {
    return (
      <section className="cc-card cc-stack" data-testid="lesson-fill-in-closed">
        <Alert>{errorText(t, q.error)}</Alert>
        {back}
      </section>
    );
  }
  if (!d || !override) return <p className="cc-muted">{t("common.loading")}</p>;
  const entry = d.closedReview ? rejected.find((op) => op.opId === reopenOpId && op.type === "lesson.end" && op.lessonId === lessonId && op.contextId === d.contextId) : undefined;
  const held = entry ? draftOfEnds([entry.payload]) : null;
  const resultsSaved = Boolean(done?.summary && !done.summary.notApplied?.includes("secretStudents"));
  const canSaveResults = Boolean(held?.secretStudents && d.state.lesson.endSteps.includes("secretStudents") &&
    !d.notAvailable.includes("secretStudents") && !resultsSaved);
  const unsavableSteps = endStepUis(Object.keys(held ?? {}).filter((key) => key !== "secretStudents" || !canSaveResults && !resultsSaved));
  const remove = entry && unsavableSteps.length ? endRemoveWords(entry, t) : undefined;
  const unsavable = entry && remove ? (
    <Alert kind="warning">
      <p>{t("lessonFillIn.closedReviewUnsavable", { steps: unsavableSteps.map((step) => t(step.title)).join(", ") })}</p>
      {canSaveResults ? <p>{t("lessonFillIn.saveResultsFirst")}</p> :
        <InlineConfirmButton guarded message={remove.question} confirmLabel={remove.label} cancelLabel={remove.cancel} onConfirm={async () => {
          await getOutbox().dismiss(entry.opId);
          onClose();
        }}>{remove.label}</InlineConfirmButton>}
    </Alert>
  ) : null;
  if (done) {
    return (
      <>
        {unsavable}
        <LessonSummaryView lessonId={lessonId} timezone={d.timezone} initial={done.summary} audience="teacher" onDone={onClose} />
      </>
    );
  }
  if (queued) {
    return (
      <section className="cc-card cc-stack" data-testid="lesson-fill-in-queued">
        <p role="status">{t("lesson.queuedEnd.offline")}</p>
        {back}
      </section>
    );
  }
  return (
    <div
      ref={box}
      className="cc-stack"
      onPointerDownCapture={touch}
      onKeyDownCapture={touch}
      onClickCapture={touch}
    >
      {unsavable}
      <LessonStateOverride.Provider value={override}>
        <EndLessonFlow
          key={kept.current.key}
          context={{
            id: d.contextId,
            className: d.className,
            subjectName: d.subjectName,
          }}
          lesson={d.state.lesson}
          live={d.state.lesson.status === "active"}
          teacherRecovery={d.state.lesson.status === "active"}
          initialRefusal={refused ?? kept.current.refusal}
          restoredEnds={kept.current.ids}
          late={d.endedAt === null ? undefined : {
            notAvailable: d.notAvailable,
            endedAt: d.endedAt,
            until: d.fillInUntil,
            timezone: d.timezone,
            teacherPartOnly: d.teacherPartOnly || Boolean(d.closedReview),
            closedReview: d.closedReview,
          }}
          draft={draft ?? kept.current.draft}
          reviewDecisions={decisions.current}
          onDraft={(fn) => setDraft((x) => fn(x ?? kept.current.draft))}
          onCancel={onClose}
          onEnded={(summary) => {
            onSaved();
            setDone({ summary });
          }}
          onQueued={(opId, later) => {
            setRefused(null);
            setQueued({ opId, later });
          }}
        />
      </LessonStateOverride.Provider>
    </div>
  );
}
