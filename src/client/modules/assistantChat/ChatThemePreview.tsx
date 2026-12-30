/**
 * "Preview theme" under a theme the assistant shows (`preview_theme`) or offers to save
 * (`import_theme_draft`) (owner 2026-11-12, D-196 note): the page asks the server for that call's
 * package, checked again by the theme validator (`assistantCallTheme`), and shows the same preview as
 * Admin → Themes (classroom, student page, board, celebration, engine, mascot, sounds, contrast). The
 * package is registered only as a preview (`cc-preview--<key>`), never offered to classes; nothing is
 * saved. A package with errors shows how many instead of a preview; one from before the theme update that
 * is not valid any more says that it was removed (S58a).
 */
import { useState } from "react";
import * as C from "../../../shared/contracts/assistantChat.ts";
import { call } from "../../lib/api.ts";
import { getDisplay } from "../../lib/display.ts";
import { ThemeProvider, themeOf, useThemeLabels, playThemeSound } from "../../themes/index.tsx";
import { SOUND_EVENTS } from "../../themes/types.ts";
import { errorText } from "../../lib/errors.ts";
import { useI18n } from "../../lib/i18n.tsx";
import { ThemePackagePreview } from "../../routes/admin/Themes.tsx";
import { previewKey, registerThemePackage } from "../../themes/custom.tsx";
import { Button } from "../../ui/Button.tsx";
import { Alert } from "../../ui/Feedback.tsx";
import { IconLayout } from "../../ui/icons.tsx";

type State =
  | { kind: "closed" }
  | { kind: "loading" }
  | { kind: "shown"; themeKey: string }
  | { kind: "invalid"; errors: number }
  | { kind: "removed" }
  | { kind: "failed"; message: string };

export function ChatThemePreview({ chatId, messageId, callId, designOnly = false }: {
  chatId: string; messageId: string; callId: string; designOnly?: boolean;
}) {
  const { t } = useI18n();
  const [state, setState] = useState<State>({ kind: "closed" });
  const open = async () => {
    setState({ kind: "loading" });
    try {
      const r = await call(C.assistantCallTheme, { chatId, messageId, callId });
      if (r.removed) return setState({ kind: "removed" });
      if (!r.package) return setState({ kind: "invalid", errors: r.report.errors.length });
      const key = previewKey(r.package.key);
      if (!registerThemePackage(r.package, "preview", key)) return setState({ kind: "invalid", errors: Math.max(1, r.report.errors.length) });
      setState({ kind: "shown", themeKey: key });
    } catch (e) {
      setState({ kind: "failed", message: errorText(t, e) });
    }
  };
  const close = () => setState({ kind: "closed" });
  return (
    <div className="cc-assistant__theme-preview" data-testid="assistant-theme-preview">
      {state.kind === "shown" ? (
        designOnly ? <DesignPreview themeKey={state.themeKey} close={close} />
          : <ThemePackagePreview themeKey={state.themeKey} onClose={close} />
      ) : (
        <div>
          <Button size="small" isDisabled={state.kind === "loading"} onPress={() => void open()} data-testid="assistant-theme-preview-open">
            <IconLayout />
            <span>{t("assistantChat.themePreview.open")}</span>
          </Button>
        </div>
      )}
      {state.kind === "invalid" ? <Alert kind="warning">{t("assistantChat.themePreview.invalid", { count: state.errors })}</Alert> : null}
      {state.kind === "removed" ? <Alert kind="warning">{t("assistantChat.value.themeRemoved")}</Alert> : null}
      {state.kind === "failed" ? <Alert>{state.message}</Alert> : null}
    </div>
  );
}

function DesignPreview({ themeKey, close }: { themeKey: string; close: () => void }) {
  const { t } = useI18n();
  const def = themeOf(themeKey);
  const labels = useThemeLabels(def);
  return (
    <ThemeProvider theme={themeKey} className="cc-assistant__design cc-stack">
      <div className="cc-row">
        <h3 className="cc-h3">{t("themes.preview.heading", { name: labels.name })}</h3>
        <Button onPress={close}>{t("themes.preview.close")}</Button>
      </div>
      <p>{t("assistantChat.flow.designOnly")}</p>
      <p>{labels.description}</p>
      <div className="cc-row">
        <span className="cc-assistant__swatch">{t("themes.contrast.sample")}</span>
      </div>
      <h4 className="cc-h3">{t("themes.preview.sounds")}</h4>
      {def.sounds ? (
        <div className="cc-row">
          {SOUND_EVENTS.map((event) => (
            <Button key={event} onPress={() => playThemeSound(getDisplay(), def, event)}>{t(`sound.${event}`)}</Button>
          ))}
        </div>
      ) : <p>{t("themes.issue.SILENT")}</p>}
    </ThemeProvider>
  );
}
