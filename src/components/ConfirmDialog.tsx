import { useState } from "react";
import { useI18n } from "../i18n";
import { Dialog, DialogSection } from "./Dialog";

/**
 * The console's replacement for window.confirm: a real dialog that matches the rest
 * of the UI, keeps focus inside, and can require the operator to type the target's
 * name for the irreversible ones. Nothing is sent until the primary action is pressed.
 */
export function ConfirmDialog({
  title,
  lede,
  confirmLabel,
  tone = "danger",
  requireText,
  summary,
  busy = false,
  error = null,
  onConfirm,
  onClose,
}: {
  title: string;
  lede?: string;
  confirmLabel: string;
  tone?: "danger" | "primary";
  /** When set, the operator must type this exact text before the action is enabled. */
  requireText?: string;
  summary?: string;
  busy?: boolean;
  error?: unknown;
  onConfirm: () => void;
  onClose: () => void;
}) {
  const { t } = useI18n();
  const [typed, setTyped] = useState("");
  const typedOk = !requireText || typed.trim() === requireText;
  const ready = typedOk && !busy;

  return (
    <Dialog
      title={title}
      lede={lede}
      onClose={onClose}
      onSubmit={(event) => {
        event.preventDefault();
        if (ready) onConfirm();
      }}
      summary={summary ?? (requireText && !typedOk ? `Type “${requireText}” to confirm.` : confirmLabel)}
      summaryDim={!typedOk}
      error={error}
      actions={
        <>
          <button type="button" className="dlg-secondary" onClick={onClose}>
            Cancel
          </button>
          <button type="submit" className={tone === "danger" ? "dlg-danger" : "dlg-primary"} disabled={!ready}>
            {busy ? "Working…" : confirmLabel}
          </button>
        </>
      }
    >
      {requireText ? (
        <DialogSection label={t("Confirm")} note="this cannot be undone">
          <div className="dlg-field">
            <label htmlFor="confirm-typed">
              Type <strong>{requireText}</strong> to continue
            </label>
            <input
              id="confirm-typed"
              className="dlg-input"
              value={typed}
              onChange={(event) => setTyped(event.target.value)}
              autoComplete="off"
              spellCheck={false}
              aria-invalid={typed.length > 0 && !typedOk ? true : undefined}
            />
            <small>{t("Guards against a misclick on an action that cannot be reversed.")}</small>
          </div>
        </DialogSection>
      ) : null}
    </Dialog>
  );
}
