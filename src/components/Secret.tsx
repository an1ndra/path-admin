import { useState } from "react";
import { useI18n } from "../i18n";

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
    <span className="secret">
      <code className="mono">{revealed ? value : mask(value)}</code>
      <button
        type="button"
        className="ghost secret-icon"
        aria-label={revealed ? t("Hide {label}", { label }) : t("Show {label}", { label })}
        aria-pressed={revealed}
        title={revealed ? t("Hide") : t("Show")}
        onClick={() => setRevealed((current) => !current)}
      >
        <Eye open={revealed} />
      </button>
      <button type="button" className="ghost" onClick={() => void copy()}>
        {copied ? t("Copied") : t("Copy")}
      </button>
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

function Eye({ open }: { open: boolean }) {
  return (
    <svg
      width="15"
      height="15"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      {open ? (
        <>
          <path d="M17.94 17.94A10.07 10.07 0 0 1 12 20c-7 0-11-8-11-8a18.45 18.45 0 0 1 5.06-5.94" />
          <path d="M9.9 4.24A9.12 9.12 0 0 1 12 4c7 0 11 8 11 8a18.5 18.5 0 0 1-2.16 3.19" />
          <path d="M14.12 14.12a3 3 0 1 1-4.24-4.24" />
          <line x1="1" y1="1" x2="23" y2="23" />
        </>
      ) : (
        <>
          <path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z" />
          <circle cx="12" cy="12" r="3" />
        </>
      )}
    </svg>
  );
}
