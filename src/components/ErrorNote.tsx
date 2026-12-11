import { useEffect, useRef, useState } from "react";
import { useI18n } from "../i18n";
import { Copy } from "lucide-react";
import { ApiError } from "../api";

const COPY_FEEDBACK_MS = 1500;

/**
 * Renders a failed call with what an operator needs to act on it: the message, the error
 * code, the gateway's request id (which is the same id in the server logs) and a one-click
 * copy of the whole thing for a bug report.
 */
export function ErrorNote({ error }: { error: unknown }) {
  const { t } = useI18n();
  const [copied, setCopied] = useState(false);
  const [copyFailed, setCopyFailed] = useState(false);
  const feedbackTimer = useRef<number | null>(null);
  useEffect(
    () => () => {
      if (feedbackTimer.current) window.clearTimeout(feedbackTimer.current);
    },
    [],
  );
  if (!error) return null;

  const api = error instanceof ApiError ? error : null;
  const message = error instanceof Error ? error.message : String(error);
  // Known backend messages (e.g. "No such endpoint.") localize via the dictionary;
  // unknown messages fall back to themselves. Clipboard copies keep the original.
  const displayMessage = t(message);

  async function copy() {
    const text = api ? api.toText() : message;
    if (feedbackTimer.current) window.clearTimeout(feedbackTimer.current);
    try {
      await navigator.clipboard.writeText(text);
      setCopied(true);
      setCopyFailed(false);
    } catch {
      setCopied(false);
      setCopyFailed(true);
    }
    feedbackTimer.current = window.setTimeout(() => {
      setCopied(false);
      setCopyFailed(false);
    }, COPY_FEEDBACK_MS);
  }

  return (
    <div className="error-box">
      <div role="alert">
        <div className="error-line">
          <strong>{displayMessage}</strong>
        </div>
      </div>
      <div className="error-meta">
        {api ? <span className="badge neutral">HTTP {api.status}</span> : null}
        {api?.code ? <span className="badge bad">{api.code}</span> : null}
        {api?.param ? <span className="muted">param: {api.param}</span> : null}
        {api?.requestId ? (
          <span className="muted mono" title={t("matches the gateway log")}>
            request {api.requestId}
          </span>
        ) : null}
        <button type="button" className="ghost small" onClick={copy}>
          <Copy size={13} aria-hidden="true" />
          {t("Copy details")}
        </button>
        <span className="muted" role="status" aria-live="polite">
          {copied ? t("Copied") : copyFailed ? t("Copy failed") : ""}
        </span>
      </div>
    </div>
  );
}
