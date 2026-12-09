/**
 * A tiny in-memory data cache shared by the page hooks. The admin console is a
 * single-user control surface, so a full query library would be overkill; this
 * exists to make revisiting a page show its last data while the fresh request
 * runs in the background.
 */
const store = new Map<string, { value: unknown; at: number }>();

export function cacheGet<T>(key: string): T | undefined {
  return store.get(key)?.value as T | undefined;
}

/** When the cached value was stored, so a page can say how old it is. */
export function cacheTime(key: string): number | null {
  return store.get(key)?.at ?? null;
}

export function cacheSet<T>(key: string, value: T): void {
  store.set(key, { value, at: Date.now() });
}

/** Cleared whenever the session changes so one token never sees another's data. */
export function cacheClear(): void {
  store.clear();
}
