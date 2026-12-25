import { useEffect, useRef, useState, type ReactNode } from "react";
import { Modal, cn } from "@heroui/react";
import { useI18n } from "../i18n";
import { ApiError } from "../api";
import { X } from "./icons";

/**
 * The shared dialog shell: dimmed page, fixed header and footer around a scrollable
 * body, Escape to close, focus trapped inside, first field focused, background locked.
 *
 * The footer owns exactly one status row. It shows the live summary, or the server
 * error in the same 34px strip — so a failed save never moves the buttons under the
 * operator's cursor.
 */
export function Dialog({
  title,
  lede,
  onClose,
  onSubmit,
  summary,
  summaryDim = false,
  error,
  actions,
  children,
  wide = false,
}: {
  title: string;
  lede?: string;
  onClose: () => void;
  onSubmit?: (event: React.FormEvent) => void;
  /** Live footer summary of what the primary action will do. */
  summary?: ReactNode;
  /** Dims the summary while required input is still missing. */
  summaryDim?: boolean;
  /** Server-side failure, rendered in place of the summary. */
  error?: unknown;
  actions: ReactNode;
  children: ReactNode;
  /** Wider shell for long-form editors such as the system prompt. */
  wide?: boolean;
}) {
  const { t } = useI18n();
  const contentRef = useRef<HTMLDivElement>(null);
  const closeRef = useRef<HTMLButtonElement>(null);
  const [scrolled, setScrolled] = useState(false);
  const closeRefLatest = useRef(onClose);
  closeRefLatest.current = onClose;

  // Keep the latest handler without re-running the mount effect: re-running it
  // after every keystroke would steal focus back to the first field.
  useEffect(() => {
    function focusFirst() {
      const root = contentRef.current;
      const firstField = root?.querySelector<HTMLElement>(
        'input:not([type=hidden]):not([disabled]), ' +
          'select:not([disabled]), ' +
          'textarea:not([disabled]), ' +
          '[role="combobox"]:not([aria-disabled="true"]), ' +
          '[data-slot="select-trigger"]:not([disabled])',
      );
      (firstField ??
        closeRef.current ??
        document.querySelector<HTMLElement>('[data-slot="modal-close-trigger"]'))?.focus();
    }
    focusFirst();
    const frame = requestAnimationFrame(focusFirst);
    return () => cancelAnimationFrame(frame);
  }, []);

  function body() {
    const content = (
      <>
        <Modal.Body
          className="mt-3 min-h-0 flex-1 overflow-y-auto border-t border-separator pr-3 [scrollbar-width:thin]"
          onScroll={(event) => setScrolled(event.currentTarget.scrollTop > 2)}
        >
          <div ref={contentRef}>{children}</div>
        </Modal.Body>
        <Modal.Footer className="mt-0 flex flex-col items-stretch justify-start gap-2.5 border-t border-separator pt-3.5">
          <StatusSummary summary={summary} dim={summaryDim} error={error} />
          <div className="flex justify-end gap-2 max-sm:[&>button]:flex-1">{actions}</div>
        </Modal.Footer>
      </>
    );

    return onSubmit ? (
      <form className="flex min-h-0 flex-1 flex-col" onSubmit={onSubmit} noValidate>
        {content}
      </form>
    ) : (
      <div className="flex min-h-0 flex-1 flex-col">
        {content}
      </div>
    );
  }

  return (
    <Modal.Backdrop
      isOpen
      onOpenChange={(isOpen) => {
        if (!isOpen) closeRefLatest.current();
      }}
      variant="blur"
    >
      <Modal.Container placement="center" scroll="inside">
        <Modal.Dialog
          aria-labelledby="dialog-title"
          aria-describedby={lede ? "dialog-lede" : undefined}
          data-scrolled={scrolled ? "true" : "false"}
          className={cn(
            "w-full gap-0 rounded-2xl border border-border bg-overlay p-5 text-foreground sm:p-6",
            wide
              ? "sm:w-[1040px] sm:max-w-[1040px]"
              : "sm:w-[780px] sm:max-w-[780px]",
          )}
        >
          <Modal.CloseTrigger
            ref={closeRef}
            aria-label={t("Close dialog")}
            className="end-4 top-4 h-8 w-8 rounded-[10px] text-muted hover:bg-surface-secondary"
          >
            <X size={14} aria-hidden="true" />
          </Modal.CloseTrigger>
          <Modal.Header className="relative gap-1 pr-9">
            <Modal.Heading
              id="dialog-title"
              className="text-[17px] font-medium  text-foreground"
            >
              {title}
            </Modal.Heading>
            {lede ? (
              <p
                id="dialog-lede"
                className="mt-1 line-clamp-2 max-w-[64ch] text-xs leading-relaxed text-muted"
              >
                {lede}
              </p>
            ) : null}
          </Modal.Header>
          {body()}
        </Modal.Dialog>
      </Modal.Container>
    </Modal.Backdrop>
  );
}

/** One 34px row: either the live summary or the server error, never both. */
function StatusSummary({
  summary,
  dim,
  error,
}: {
  summary?: ReactNode;
  dim: boolean;
  error: unknown;
}) {
  const { t } = useI18n();
  if (error) {
    return (
      <div
        className="flex min-h-[34px] items-center gap-2 overflow-hidden rounded-lg border border-danger/30 bg-danger-soft px-3 py-2 text-xs text-danger-soft-foreground max-sm:whitespace-normal sm:h-[34px] sm:py-0"
        role="alert"
        title={errorDetail(error)}
      >
        <span className="shrink-0 text-xs font-medium   text-danger">
          {t("Error")}
        </span>
        <span className="min-w-0 flex-1 truncate max-sm:whitespace-normal">{errorMessage(error)}</span>
      </div>
    );
  }
  return (
    <div
      className={cn(
        "flex min-h-[34px] items-center overflow-hidden rounded-lg border border-separator bg-surface-secondary px-3 py-2 text-xs text-muted max-sm:whitespace-normal sm:h-[34px] sm:py-0",
        dim && "text-muted/60",
      )}
      data-dim={dim}
      aria-live="polite"
    >
      <span className="min-w-0 flex-1 truncate max-sm:whitespace-normal">{summary}</span>
    </div>
  );
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

function errorDetail(error: unknown): string {
  if (error instanceof ApiError) return error.toText();
  return errorMessage(error);
}

export function DialogSection({
  label,
  note,
  children,
}: {
  label: string;
  note?: string;
  children: ReactNode;
}) {
  return (
    <section
      className="mt-3.5 border-t border-separator pt-2.5 first:mt-0 first:border-t-0 first:pt-0"
      aria-label={label}
    >
      <div className="mb-2 flex items-baseline justify-between gap-3">
        <h3 className="m-0 text-xs font-medium   text-muted">
          {label}
        </h3>
        {note ? (
          <span
            className="text-right text-xs text-muted/70 max-sm:hidden"
            title={note}
          >
            {note}
          </span>
        ) : null}
      </div>
      {children}
    </section>
  );
}

export function DialogActions({ children }: { children: ReactNode }) {
  return <div className="flex justify-end gap-2">{children}</div>;
}
