import { useEffect, useRef, useState } from "react";

/** True while the tab is visible; polling pauses in a background tab. */
export function useDocumentVisible(): boolean {
  const [visible, setVisible] = useState(() =>
    typeof document === "undefined" ? true : document.visibilityState !== "hidden",
  );

  useEffect(() => {
    const onChange = () => setVisible(document.visibilityState !== "hidden");
    document.addEventListener("visibilitychange", onChange);
    return () => document.removeEventListener("visibilitychange", onChange);
  }, []);

  return visible;
}

/**
 * Calls `tick` every `ms` while the tab is visible. A background tab does not
 * keep hitting the gateway, and coming back to the tab refreshes immediately so
 * the operator never reads a number that went stale while they were away.
 *
 * The callback is kept in a ref, so an inline arrow does not restart the timer.
 */
export function usePolling(tick: () => void, ms: number, enabled = true): void {
  const tickRef = useRef(tick);
  tickRef.current = tick;
  const visible = useDocumentVisible();

  useEffect(() => {
    if (!enabled || !visible || ms <= 0) return;
    let timer = 0;
    const schedule = () => {
      window.clearInterval(timer);
      timer = window.setInterval(() => tickRef.current(), ms);
    };
    schedule();
    // Returning to the tab means the last poll could be arbitrarily old.
    const onVisible = () => {
      if (document.visibilityState !== "hidden") {
        tickRef.current();
        schedule();
      }
    };
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      window.clearInterval(timer);
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, [enabled, visible, ms]);
}

/** Debounces a fast-changing value so a search box does not fire a request per keystroke. */
export function useDebounced<T>(value: T, ms = 300): T {
  const [debounced, setDebounced] = useState(value);

  useEffect(() => {
    const timer = window.setTimeout(() => setDebounced(value), ms);
    return () => window.clearTimeout(timer);
  }, [value, ms]);

  return debounced;
}
