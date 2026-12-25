import { createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode } from "react";
import { Alert, CloseButton } from "@heroui/react";
import { Check, CircleAlert, Info, X } from "./icons";

export type ToastTone = "success" | "error" | "info";

interface ToastItem {
  id: number;
  tone: ToastTone;
  message: string;
}

const ToastContext = createContext<{
  success: (message: string) => void;
  error: (message: string) => void;
  info: (message: string) => void;
} | null>(null);

/** Transient status feedback that never shifts page layout (unlike inline notes). */
export function useToast() {
  const ctx = useContext(ToastContext);
  if (!ctx) {
    throw new Error("useToast must be used inside <ToastProvider>");
  }
  return ctx;
}

/** Fire a toast from non-React code (e.g. the download helper in api.ts). */
export function toastEvent(tone: ToastTone, message: string): void {
  window.dispatchEvent(new CustomEvent("path-toast", { detail: { tone, message } }));
}

const AUTO_DISMISS_MS = 4500;

function toastStatus(tone: ToastTone) {
  switch (tone) {
    case "success":
      return "success" as const;
    case "error":
      return "danger" as const;
    default:
      return "accent" as const;
  }
}

function toastIcon(tone: ToastTone) {
  switch (tone) {
    case "success":
      return <Check size={15} aria-hidden="true" />;
    case "error":
      return <CircleAlert size={15} aria-hidden="true" />;
    default:
      return <Info size={15} aria-hidden="true" />;
  }
}

export function ToastProvider({ children }: { children: ReactNode }) {
  const [toasts, setToasts] = useState<ToastItem[]>([]);
  const seq = useRef(0);

  const push = useCallback((tone: ToastTone, message: string) => {
    const id = ++seq.current;
    setToasts((prev) => [...prev.slice(-3), { id, tone, message }]);
    window.setTimeout(() => {
      setToasts((prev) => prev.filter((t) => t.id !== id));
    }, AUTO_DISMISS_MS);
  }, []);

  useEffect(() => {
    const handler = (event: Event) => {
      const detail = (event as CustomEvent<{ tone?: ToastTone; message?: string }>).detail;
      if (detail?.message) {
        push(detail.tone ?? "info", detail.message);
      }
    };
    window.addEventListener("path-toast", handler);
    return () => window.removeEventListener("path-toast", handler);
  }, [push]);

  return (
    <ToastContext.Provider
      value={{
        success: (message) => push("success", message),
        error: (message) => push("error", message),
        info: (message) => push("info", message),
      }}
    >
      {children}
      <div
        className="fixed bottom-5 right-5 z-[110] flex max-w-[min(92vw,400px)] flex-col gap-2.5 max-sm:inset-x-3 max-sm:bottom-3 max-sm:max-w-none"
        aria-live="polite"
      >
        {toasts.map((toast) => (
          <Alert
            key={toast.id}
            status={toastStatus(toast.tone)}
            role={toast.tone === "error" ? "alert" : "status"}
            className="pointer-events-auto w-full flex-row items-start gap-2.5 rounded-xl border border-separator bg-overlay px-3 py-2.5 text-overlay-foreground shadow-overlay"
          >
            <Alert.Indicator className="p-0.5">{toastIcon(toast.tone)}</Alert.Indicator>
            <Alert.Content className="min-w-0 flex-1">
              <Alert.Title className="break-words text-[13px] font-normal leading-relaxed text-foreground">
                {toast.message}
              </Alert.Title>
            </Alert.Content>
            <CloseButton
              aria-label="Dismiss"
              className="size-5 shrink-0 rounded-[10px] bg-transparent p-0 text-muted hover:bg-surface-secondary [&>svg]:size-3"
              onPress={() => setToasts((prev) => prev.filter((t) => t.id !== toast.id))}
            >
              <X size={12} aria-hidden="true" />
            </CloseButton>
          </Alert>
        ))}
      </div>
    </ToastContext.Provider>
  );
}
