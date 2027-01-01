import { useQuery } from "@tanstack/react-query";
import { useEffect, useId, useRef, useState } from "react";
import type { z } from "zod";
import * as C from "../../../shared/contracts/assistantChat.ts";
import { pictureLimitBlock } from "../../../shared/contracts/themeBuilds.ts";
import { ApiError, call } from "../../lib/api.ts";
import { errorText } from "../../lib/errors.ts";
import { useI18n } from "../../lib/i18n.tsx";
import { Button, buttonClass } from "../../ui/Button.tsx";
import { Alert } from "../../ui/Feedback.tsx";
import { PictureAllowance, PictureBlock, ThemeMascot } from "../themeDesign/ThemeStages.tsx";
import { LookPreview } from "../themeDesign/LookPreview.tsx";

type Flow = z.infer<typeof C.assistantThemeFlow.output>;

export function ChatThemeFlow({ chatId, messageId, callId, buildPath, name, newest, latest, onSaved }: {
  chatId: string; messageId: string; callId: string; buildPath?: string; name: string;
  newest: boolean; latest: boolean; onSaved: (id: string) => void;
}) {
  const { t } = useI18n();
  const input = { chatId, messageId, callId };
  const heading = useRef<HTMLHeadingElement>(null);
  const fallbackId = useId();
  const q = useQuery({
    queryKey: ["sensitive", "assistant-theme-flow", chatId, messageId, callId],
    queryFn: () => call(C.assistantThemeFlow, input),
    refetchInterval: (query) => !query.state.error && query.state.data?.working ? 1800 : false,
    retry: false,
  });
  const { data, refetch } = q;
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [saveBlocked, setSaveBlocked] = useState(false);
  const inFlight = useRef(false);
  const attemptedSave = useRef<number | null>(null);
  const saved = data?.save === "saved";
  useEffect(() => { if (saved) onSaved(callId); }, [saved, onSaved, callId]);
  const saveVersion = data?.save === "ready" ? data.version : null;
  useEffect(() => {
    if (saveVersion === null || attemptedSave.current === saveVersion) return;
    attemptedSave.current = saveVersion;
    let mounted = true;
    void call(C.saveAssistantTheme, { chatId, messageId, callId, version: saveVersion, automatic: true }).then(
      (result) => { if (mounted) setSaveBlocked(!result.saved); },
      () => { if (mounted) setSaveBlocked(true); },
    ).finally(() => { if (mounted) void refetch(); });
    return () => { mounted = false; };
  }, [chatId, messageId, callId, saveVersion, refetch]);

  async function make(action: Flow["actions"][number]) {
    if (!data?.maker || inFlight.current || q.isError) return;
    heading.current?.focus();
    inFlight.current = true;
    setBusy(true);
    setError(null);
    try {
      await call(C.makeAssistantThemePictures, { ...input, kind: action.kind, pictures: action.pictures,
        maker: data.maker, version: data.version, opId: crypto.randomUUID() });
    } catch (reason) {
      setError(errorText(t, reason));
    } finally {
      // This also reconciles a lost reply: do not offer an old paid button until the state is read.
      await q.refetch();
      inFlight.current = false;
      setBusy(false);
    }
  }

  async function saveManually(acceptFallback: boolean) {
    if (!data || (acceptFallback ? !data.saveWithFallback : data.save !== "manual") || inFlight.current || q.isError) return;
    inFlight.current = true;
    setBusy(true);
    setSaveBlocked(false);
    setError(null);
    try {
      const result = await call(C.saveAssistantTheme, { ...input, version: data.version, acceptFallback });
      setSaveBlocked(!result.saved);
    } catch (reason) {
      setError(errorText(t, reason));
    } finally {
      await refetch();
      inFlight.current = false;
      setBusy(false);
    }
  }

  const refused = data?.failures.length ?? 0;
  const charged = data?.failures.filter((p) => p.charged).length ?? 0;
  const repeated = data?.failures.filter((p) => p.repeated).map((p) => p.name) ?? [];
  const fallback = data?.saveWithFallback;
  const mascotDone = data?.mascot === "ready" || data?.mascot === "base" || data?.mascot === "none";
  const batchBlock = data && pictureLimitBlock(data.left, mascotDone ? data.otherNeeded : 1);
  const remakeBlock = data?.mascot === "ready" ? pictureLimitBlock(data.left, data.otherNeeded + 1) : null;
  const step = data?.save === "manual" ? "stepSave" : !data || !mascotDone && !data.image ? "stepMascot"
    : data.save !== "waiting" ? "stepSave" : "stepOther";
  const gone = q.error instanceof ApiError && q.error.status === 404;
  // Older completed builds already have a link on their original card. Keep any save warnings.
  if (!latest && (gone || (saved && !data.saveWarnings.length))) return null;
  return (
    <details open={newest || latest && (saved || gone)} className="cc-assistant__waiting" data-testid="assistant-theme-flow">
      <summary>{name}</summary>
      <section className="cc-stack">
      <h3 className="cc-h3" ref={heading} tabIndex={-1}>{t(`assistantChat.flow.${step}`)}</h3>
      {q.isError ? <Alert>{errorText(t, q.error)}</Alert> : !data ? (
        <p role="status">{t("common.loading")}</p>
      ) : (
        <>
          {data.look && !data.image && data.save !== "saved" ? <LookPreview look={data.look} /> : null}
          {data.save !== "saved" ? <ThemeMascot state={data.mascot} image={data.image} ready={data.ready} total={data.total} /> : null}
          {data.save !== "saved" && !data.working && refused > 0 ? (
            <p role="status">
              {t(refused === 1 ? "assistantChat.flow.refusedOne" : "assistantChat.flow.refused", { count: refused })}{" "}
              {t(charged === 1 ? "assistantChat.flow.chargedOne" : "assistantChat.flow.charged", { count: charged })}{" "}
              {t("assistantChat.flow.noAutoRetry")}
            </p>
          ) : null}
          {data.save !== "saved" && refused > 0 ? (
            <ul className="cc-assistant__items">
              {data.failures.map((p) => <li key={p.name}><strong>{p.name}</strong>{p.reason ? `: ${p.reason}` : null}</li>)}
            </ul>
          ) : null}
          {data.save !== "saved" && data.uncertain.length > 0 ? (
            <p>{t("assistantChat.flow.uncertain", { pictures: data.uncertain.join(", ") })}{" "}
              {buildPath ? <a href={buildPath}>{t("assistantChat.flow.checkUncertain")}</a> : null}
            </p>
          ) : null}
          {!data.working && data.save !== "saved" && repeated.length > 0 ? (
            <div className="cc-stack">
              <p>{t("assistantChat.flow.repeatRefusal", { pictures: repeated.join(", ") })}</p>
              {buildPath ? <a className={buttonClass("secondary")} href={buildPath}>{t("assistantChat.flow.openPictureChoices")}</a> : null}
            </div>
          ) : null}
          {data.save === "saved" ? (
            <>
              <p role="status">{t("assistantChat.flow.saved")}</p>
              {data.saveWarnings.length ? (
                <ul className="cc-assistant__items">{data.saveWarnings.map((warning) => <li key={warning}>{warning}</li>)}</ul>
              ) : null}
            </>
          ) : (
            <>
              {data.save === "blocked" || saveBlocked ? <Alert>{t("assistantChat.flow.notSaved")}</Alert> : null}
              {!data.working && data.save === "waiting" ? <PictureAllowance left={data.left} /> : null}
              {!data.working && data.save === "waiting" && (!data.maker || batchBlock) ? (
                <p>{!data.maker ? t("assistantChat.flow.makerUnavailable") : <PictureBlock reason={batchBlock!} />}</p>
              ) : null}
              {data.lookNeedsSave ? <p>{t("themeDesign.manualAfterChange")}</p>
                : data.actions.some((a) => a.kind === "other") || data.working > 0 && data.image ? <p>{t("assistantChat.flow.autoSave")}</p> : null}
              {fallback ? (
                <div id={fallbackId}>
                  <p>{fallback.basePictures.length ? t(fallback.basePictures.length === 1 ? "assistantChat.flow.basePicturesOne" : "assistantChat.flow.basePictures",
                    { count: fallback.basePictures.length, pictures: fallback.basePictures.join(", ") }) : t("assistantChat.flow.keepPictures")}</p>
                  {fallback.restingPictures.length ? <p>{t("assistantChat.flow.restingPictures", { pictures: fallback.restingPictures.join(", ") })}</p> : null}
                </div>
              ) : null}
              <div className="cc-row">
                {fallback || data.save === "manual" ? (
                  <Button isDisabled={busy} aria-describedby={fallback ? fallbackId : undefined} onPress={() => void saveManually(Boolean(fallback))}>
                    {t("assistantChat.flow.saveNow")}
                  </Button>
                ) : null}
                {!data.working && data.save === "waiting" && data.maker && remakeBlock ? <div className="cc-stack">
                  <Button isDisabled>{t("assistantChat.flow.retry")}</Button>
                  {!batchBlock ? <p>{t("themeDesign.remakeNeedsRoom")} <PictureBlock reason={remakeBlock} /></p> : null}
                </div> : null}
                {data.actions.map((a) => (
                  <Button key={a.kind} isDisabled={busy} variant={a.kind === "other" || data.mascot !== "ready" ? "primary" : "secondary"}
                    onPress={() => void make(a)}>
                    {t(a.kind === "mascot" ? "assistantChat.flow.retry" : a.pictures.length === 1
                      ? "assistantChat.flow.otherOne" : "assistantChat.flow.other", { count: a.pictures.length })}
                  </Button>
                ))}
              </div>
              {!data.working && data.missing.length > 0 && (data.failures.length > 0 || !data.actions.some((a) => a.kind === "other")) ? (
                <details>
                  <summary>{t("assistantChat.flow.notReady")}</summary>
                  <p>{t("assistantChat.flow.missing", { pictures: data.missing.join(", ") })}</p>
                </details>
              ) : null}
              {data.actions.map((a) => (
                <details key={a.kind}>
                  <summary>{t("assistantChat.card.picturePrompts")} — {t(a.kind === "mascot" ? "assistantChat.flow.stepMascot" : "assistantChat.flow.stepOther")}</summary>
                  <ul className="cc-assistant__items">{a.names.map((name, i) => (
                    <li key={name}><strong>{name}</strong>{a.prompts[i] ? `: ${a.prompts[i]}` : null}</li>
                  ))}</ul>
                </details>
              ))}
            </>
          )}
        </>
      )}
      {error ? <Alert>{error}</Alert> : null}
      <div className="cc-row">
        {data?.save === "saved" ? (
          <a className={buttonClass("secondary")} href="/admin/themes">{t("assistantChat.flow.themes")}</a>
        ) : null}
        {buildPath && !saved ? (
          <a className={buttonClass("secondary")} href={buildPath} data-testid="assistant-theme-build-link">{t("assistantChat.card.lookAtPictures")}</a>
        ) : null}
      </div>
      </section>
    </details>
  );
}
