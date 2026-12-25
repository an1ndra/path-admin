import { useEffect, useRef, useState } from "react";
import { Alert, Button, Chip } from "@heroui/react";
import { useI18n } from "../i18n";
import { Copy } from "./icons";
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
    <Alert
      status="danger"
      className="mb-3.5 items-start gap-3 rounded-xl border border-danger/30 bg-danger-soft/45 px-3 py-2.5 shadow-none"
    >
      <Alert.Indicator className="p-0.5" />
      <Alert.Content className="min-w-0 flex-1 gap-2">
        <Alert.Title role="alert" className="text-[13px] font-medium text-danger-soft-foreground">
          <strong>{displayMessage}</strong>
        </Alert.Title>
        <div className="mt-1 flex flex-wrap items-center gap-2 text-xs">
          {api ? (
            <Chip
              color="default"
              variant="soft"
              size="sm"
              className="px-2 py-0 text-xs leading-5"
            >
              HTTP {api.status}
            </Chip>
          ) : null}
          {api?.code ? (
            <Chip
              color="danger"
              variant="soft"
              size="sm"
              className="px-2 py-0 text-xs leading-5"
            >
              {api.code}
            </Chip>
          ) : null}
          {api?.param ? <span className="text-muted">param: {api.param}</span> : null}
          {api?.requestId ? (
            <span className="font-mono text-muted" title={t("matches the gateway log")}>
              request {api.requestId}
            </span>
          ) : null}
          <Button
            variant="ghost"
            size="sm"
            className="h-7 px-2 text-xs"
            onPress={() => void copy()}
          >
            <Copy size={13} aria-hidden="true" />
            {t("Copy details")}
          </Button>
          <span className="text-muted" role="status" aria-live="polite">
            {copied ? t("Copied") : copyFailed ? t("Copy failed") : ""}
          </span>
        </div>
      </Alert.Content>
    </Alert>
  );
}
