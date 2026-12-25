import { useState } from "react";
import { Button, Input, Label, TextField } from "@heroui/react";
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
  const invalid = typed.length > 0 && !typedOk;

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
          <Button type="button" variant="secondary" size="sm" onPress={onClose}>
            Cancel
          </Button>
          <Button
            type="submit"
            size="sm"
            variant={tone === "danger" ? "danger" : "primary"}
            isDisabled={!ready}
          >
            {busy ? "Working…" : confirmLabel}
          </Button>
        </>
      }
    >
      {requireText ? (
        <DialogSection label={t("Confirm")} note="this cannot be undone">
          <TextField
            id="confirm-typed"
            className="flex flex-col gap-1.5"
            value={typed}
            onChange={setTyped}
            isInvalid={invalid}
            variant="secondary"
          >
            <Label className="text-xs font-medium text-foreground">
              Type <strong>{requireText}</strong> to continue
            </Label>
            <Input
              autoComplete="off"
              spellCheck={false}
              aria-invalid={invalid ? true : undefined}
            />
            <span className="block min-h-[14px] text-xs leading-[14px] text-muted">
              {t("Guards against a misclick on an action that cannot be reversed.")}
            </span>
          </TextField>
        </DialogSection>
      ) : null}
    </Dialog>
  );
}
