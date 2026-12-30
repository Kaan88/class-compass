import { useQuery } from "@tanstack/react-query";
import { useEffect, useRef, useState } from "react";
import type { z } from "zod";
import * as C from "../../../shared/contracts/assistantChat.ts";
import { call } from "../../lib/api.ts";
import { errorText } from "../../lib/errors.ts";
import { useI18n } from "../../lib/i18n.tsx";
import { Button, buttonClass } from "../../ui/Button.tsx";
import { Alert } from "../../ui/Feedback.tsx";

type Flow = z.infer<typeof C.assistantThemeFlow.output>;

export function ChatThemeFlow({ chatId, messageId, callId, buildPath }: {
  chatId: string; messageId: string; callId: string; buildPath?: string;
}) {
  const { t } = useI18n();
  const input = { chatId, messageId, callId };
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
  const saveVersion = data?.save === "ready" ? data.version : null;
  useEffect(() => {
    if (saveVersion === null || attemptedSave.current === saveVersion) return;
    attemptedSave.current = saveVersion;
    let mounted = true;
    void call(C.saveAssistantTheme, { chatId, messageId, callId, version: saveVersion }).then(
      (result) => { if (mounted) setSaveBlocked(!result.saved); },
      () => { if (mounted) setSaveBlocked(true); },
    ).finally(() => { if (mounted) void refetch(); });
    return () => { mounted = false; };
  }, [chatId, messageId, callId, saveVersion, refetch]);

  async function make(action: Flow["actions"][number]) {
    if (!data?.maker || inFlight.current || q.isError) return;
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

  async function saveWithFallback() {
    if (!data?.saveWithFallback || inFlight.current || q.isError) return;
    inFlight.current = true;
    setBusy(true);
    setSaveBlocked(false);
    setError(null);
    try {
      const result = await call(C.saveAssistantTheme, { ...input, version: data.version, acceptFallback: true });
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
  const step = !data || data.mascot !== "ready" && !data.image ? "stepMascot"
    : data.save !== "waiting" ? "stepSave" : "stepOther";
  return (
    <section className="cc-assistant__waiting cc-stack" data-testid="assistant-theme-flow">
      <h3 className="cc-h3">{t(`assistantChat.flow.${step}`)}</h3>
      {q.isError ? <Alert>{errorText(t, q.error)}</Alert> : !data ? (
        <p role="status">{t("common.loading")}</p>
      ) : (
        <>
          <p role="status">{t(`assistantChat.flow.mascot.${data.mascot}`)}{" "}
            {t("assistantChat.flow.progress", { ready: data.ready, total: data.total })}</p>
          {data.image ? <img className="cc-assistant__mascot" src={data.image} alt={t("themes.build.picture.mascot.idle")} decoding="async" /> : null}
          {!data.working && refused > 0 ? (
            <p role="status">
              {t(refused === 1 ? "assistantChat.flow.refusedOne" : "assistantChat.flow.refused", { count: refused })}{" "}
              {t(charged === 1 ? "assistantChat.flow.chargedOne" : "assistantChat.flow.charged", { count: charged })}{" "}
              {t("assistantChat.flow.noAutoRetry")}
            </p>
          ) : null}
          {refused > 0 ? (
            <ul className="cc-assistant__items">
              {data.failures.map((p) => <li key={p.name}><strong>{p.name}</strong>{p.reason ? `: ${p.reason}` : null}</li>)}
            </ul>
          ) : null}
          {!data.working && data.save !== "saved" && repeated.length > 0 ? (
            <div className="cc-stack">
              <p>{t("assistantChat.flow.repeatRefusal", { pictures: repeated.join(", ") })}</p>
              {buildPath ? <a className={buttonClass("secondary")} href={buildPath}>{t("assistantChat.flow.changeExtraWords")}</a> : null}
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
              {!data.working && data.save === "waiting" ? <p>{t("themes.build.left", data.left)}</p> : null}
              {!data.working && data.save === "waiting" && (!data.maker || !data.actions.length || data.mascot === "ready" && data.otherNeeded > 0 && !data.actions.some((a) => a.kind === "other")) ? (
                <p>{t(!data.maker ? "assistantChat.flow.makerUnavailable" : "assistantChat.flow.allowanceUnavailable")}</p>
              ) : null}
              {data.actions.some((a) => a.kind === "other") ? <p>{t("assistantChat.flow.autoSave")}</p> : null}
              {fallback ? (
                <div id="assistant-theme-fallback">
                  <p>{fallback.basePictures.length ? t(fallback.basePictures.length === 1 ? "assistantChat.flow.basePicturesOne" : "assistantChat.flow.basePictures",
                    { count: fallback.basePictures.length, pictures: fallback.basePictures.join(", ") }) : t("assistantChat.flow.keepPictures")}</p>
                  {fallback.baseMascot ? <p>{t("assistantChat.flow.baseMascot")}</p> : null}
                </div>
              ) : null}
              <div className="cc-row">
                {fallback ? (
                  <Button isDisabled={busy} aria-describedby="assistant-theme-fallback" onPress={() => void saveWithFallback()}>
                    {t("assistantChat.flow.saveNow")}
                  </Button>
                ) : null}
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
              {data.actions.filter((a) => a.kind === "other").map((a) => (
                <details key={a.kind}>
                  <summary>{t("assistantChat.arg.pictures")}</summary>
                  <ul className="cc-assistant__items">{a.names.map((name) => <li key={name}>{name}</li>)}</ul>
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
        {buildPath ? (
          <a className={buttonClass("secondary")} href={buildPath} data-testid="assistant-theme-build-link">{t("assistantChat.card.lookAtPictures")}</a>
        ) : null}
      </div>
    </section>
  );
}
