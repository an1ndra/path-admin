/**
 * URL search schemas for the pages whose filters are worth sharing. Kept in one
 * module (and away from the router) so the parsers can be unit-tested and reused by
 * links elsewhere in the console.
 */

export interface UsageSearch {
  window?: string;
  keyId?: string;
  endUser?: string;
  page?: number;
}

export interface AuditSearch {
  action?: string;
  page?: number;
}

export interface DashboardSearch {
  range?: string;
  from?: string;
  to?: string;
}

export const WINDOWS = ["1h", "24h", "48h", "3d", "7d", "30d"] as const;
export const RANGES = ["24h", "48h", "3d", "7d", "30d", "custom"] as const;

/** Shared string search value: first element if repeated, trimmed, else undefined. */
export function str(value: unknown): string | undefined {
  const first = Array.isArray(value) ? value[0] : value;
  if (typeof first !== "string") return undefined;
  const trimmed = first.trim();
  return trimmed === "" ? undefined : trimmed;
}

function pageNumber(value: unknown): number | undefined {
  const page = Number(str(value));
  return Number.isFinite(page) && page > 0 ? Math.floor(page) : undefined;
}

export function usageSearch(search: Record<string, unknown>): UsageSearch {
  const range = str(search.window);
  return {
    window: WINDOWS.includes(range as (typeof WINDOWS)[number]) ? range : undefined,
    keyId: str(search.keyId),
    endUser: str(search.endUser),
    page: pageNumber(search.page),
  };
}

export function auditSearch(search: Record<string, unknown>): AuditSearch {
  return {
    action: str(search.action),
    page: pageNumber(search.page),
  };
}

export function dashboardSearch(search: Record<string, unknown>): DashboardSearch {
  const range = str(search.range);
  return {
    range: RANGES.includes(range as (typeof RANGES)[number]) ? range : undefined,
    from: str(search.from),
    to: str(search.to),
  };
}

/** Builds the canonical href for a dashboard range, omitting defaults. */
export function dashboardHref(next: DashboardSearch): string {
  const params = new URLSearchParams();
  if (next.range && next.range !== "24h") params.set("range", next.range);
  if (next.range === "custom") {
    if (next.from) params.set("from", next.from);
    if (next.to) params.set("to", next.to);
  }
  const query = params.toString();
  return query ? `/?${query}` : "/";
}
