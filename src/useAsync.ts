import { useCallback, useEffect, useRef, useState } from "react";
import { Unauthorized } from "./api";
import { useAuth } from "./auth";
import { cacheGet, cacheSet, cacheTime } from "./cache";

interface State<T> {
  data: T | null;
  error: string | null;
  loading: boolean;
  /** Wall-clock time of the last successful load, for a "data is N seconds old" stamp. */
  updatedAt: number | null;
}

/**
 * Runs a loader on mount and exposes a reload for after a mutation.
 *
 * Pass a stable `key` to cache the result. A page mounted for the first time
 * shows its skeleton; mounting it again starts from the cached value and
 * refreshes in the background, so navigation does not blank the panel.
 *
 * The loader receives an AbortSignal and must pass it to fetch: a filter change
 * or an unmount cancels the request that is no longer wanted instead of letting
 * a slow response overwrite a newer one.
 */
export function useAsync<T>(
  load: (signal: AbortSignal) => Promise<T>,
  deps: unknown[] = [],
  key?: string,
) {
  const { signOut } = useAuth();
  const [nonce, setNonce] = useState(0);
  const [state, setState] = useState<State<T>>(() => {
    const cached = key ? cacheGet<T>(key) : undefined;
    return cached !== undefined
      ? { data: cached, error: null, loading: true, updatedAt: key ? cacheTime(key) : null }
      : { data: null, error: null, loading: true, updatedAt: null };
  });
  // Keep the latest loader without making it a dependency: inline arrows are new
  // every render, and re-running on every render would refetch forever.
  const loadRef = useRef(load);
  loadRef.current = load;

  useEffect(() => {
    const controller = new AbortController();
    let cancelled = false;
    const cached = key ? cacheGet<T>(key) : undefined;
    setState((prev) => {
      if (cached !== undefined) {
        return {
          data: cached,
          error: null,
          loading: true,
          updatedAt: prev.updatedAt ?? (key ? cacheTime(key) : null),
        };
      }
      if (key !== undefined && prev.data !== null) {
        return { data: null, error: null, loading: true, updatedAt: null };
      }
      return { ...prev, loading: true, error: null };
    });
    loadRef.current(controller.signal)
      .then((data) => {
        if (cancelled) return;
        if (key) cacheSet(key, data);
        setState({ data, error: null, loading: false, updatedAt: Date.now() });
      })
      .catch((e: unknown) => {
        if (cancelled || controller.signal.aborted) return;
        if (e instanceof Unauthorized) {
          signOut();
          return;
        }
        setState((prev) => ({
          data: prev.data,
          error: e instanceof Error ? e.message : String(e),
          loading: false,
          updatedAt: prev.updatedAt,
        }));
      });
    return () => {
      cancelled = true;
      controller.abort();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [...deps, nonce, key]);

  const reload = useCallback(async () => {
    setNonce((n) => n + 1);
  }, []);

  return { ...state, reload };
}
