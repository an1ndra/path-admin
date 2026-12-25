import { useState } from "react";
import { Button } from "@heroui/react";
import { useI18n } from "../i18n";
import { Eye, EyeOff } from "./icons";

/**
 * A one-time secret (a client key or an admin token).
 *
 * Masked by default, and the full value is only put in the DOM when revealed: a
 * screenshot, a stray paste or a shared screen never exposes it by accident. Copy works
 * without revealing.
 */
export function Secret({ value, label }: { value: string; label: string }) {
  const { t } = useI18n();
  const [revealed, setRevealed] = useState(false);
  const [copied, setCopied] = useState(false);

  async function copy() {
    try {
      await navigator.clipboard.writeText(value);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1500);
    } catch {
      // Clipboard permission denied: fall back to showing it so it can be copied by hand.
      setRevealed(true);
    }
  }

  return (
    <span className="inline-flex flex-wrap items-center gap-1.5">
      <code className="break-all font-mono text-xs text-foreground">
        {revealed ? value : mask(value)}
      </code>
      <span className="inline-flex" title={revealed ? t("Hide") : t("Show")}>
        <Button
          variant="ghost"
          size="sm"
          isIconOnly
          className="size-7 min-w-7 rounded-md text-muted"
          aria-label={revealed ? t("Hide {label}", { label }) : t("Show {label}", { label })}
          aria-pressed={revealed}
          onPress={() => setRevealed((current) => !current)}
        >
          {revealed ? (
            <EyeOff size={15} aria-hidden="true" />
          ) : (
            <Eye size={15} aria-hidden="true" />
          )}
        </Button>
      </span>
      <Button
        variant="ghost"
        size="sm"
        className="h-7 px-2 text-xs"
        onPress={() => void copy()}
      >
        {copied ? t("Copied") : t("Copy")}
      </Button>
    </span>
  );
}

/** Keeps the recognizable prefix and the last four characters. */
function mask(value: string): string {
  if (value.length <= 12) {
    return "•".repeat(value.length);
  }
  return `${value.slice(0, 6)}${"•".repeat(12)}${value.slice(-4)}`;
}
