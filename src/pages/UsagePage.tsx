import { useState } from "react";
import { api, download } from "../api";
import { useAsync } from "../useAsync";
import { useI18n } from "../i18n";
import { ms, num, usd, when } from "../format";
import { Badge, Empty, Panel, SkeletonTable, Updating } from "../components/ui";
import { ErrorNote } from "../components/ErrorNote";
import type { KeyRow, UsagePage as UsagePageData } from "../types";

const RANGES = ["1h", "24h", "48h", "3d", "7d", "30d"];

/**
 * The full usage browser. The dashboard shows a slice; this page pages through the
 * stored rows and exports exactly the filtered set as CSV.
 */
export function UsagePage() {
  const { t } = useI18n();
  const [range, setRange] = useState("24h");
  const [keyId, setKeyId] = useState("");
  const [endUser, setEndUser] = useState("");
  const [page, setPage] = useState(0);
  const [note, setNote] = useState<string | null>(null);
  const limit = 50;

  const keys = useAsync(() => api<KeyRow[]>("/admin/keys"), [], "admin:keys");

  const params = new URLSearchParams({ window: range, limit: String(limit), page: String(page) });
  if (keyId) params.set("keyId", keyId);
  if (endUser.trim()) params.set("endUser", endUser.trim());
  const query = params.toString();
  const usage = useAsync(
    () => api<UsagePageData>(`/admin/usage?${query}`),
    [query],
    `admin:usage:${query}`,
  );

  function change(setter: (value: string) => void, value: string) {
    setter(value);
    setPage(0);
  }

  async function exportCsv() {
    setNote(null);
    const exportParams = new URLSearchParams({ window: range });
    if (keyId) exportParams.set("keyId", keyId);
    if (endUser.trim()) exportParams.set("endUser", endUser.trim());
    try {
      await download(`/admin/usage/export?${exportParams.toString()}`);
      setNote("CSV export started.");
    } catch (e) {
      setNote(e instanceof Error ? e.message : "Export failed");
    }
  }

  const data = usage.data;
  const rows = data?.data ?? [];
  // Older gateways do not return paging metadata; keep the page readable but do not
  // pretend Next works when the server ignores `page`.
  const paged = data != null && typeof data.total === "number";
  const total = paged ? (data?.total ?? rows.length) : rows.length;
  const hasMore = paged ? (data?.has_more ?? false) : false;

  return (
    <>
      <header className="page-head page-head-titled">
        <div className="page-head-titles">
          <h1>{t("Usage")}</h1>
          <p className="page-sub">
            Every stored request, newest first. Filter by key, end user or window, then page
            through the result or export exactly that set.
          </p>
        </div>
      </header>
      {note ? <p className="note">{note}</p> : null}

      <div className="page-toolbar">
        <label>
          Window
          <select value={range} onChange={(e) => change(setRange, e.target.value)}>
            {RANGES.map((r) => (
              <option key={r} value={r}>{r}</option>
            ))}
          </select>
        </label>
        <label>
          Client key
          <select value={keyId} onChange={(e) => change(setKeyId, e.target.value)}>
            <option value="">all keys</option>
            {(keys.data ?? []).map((k) => (
              <option key={k.id} value={String(k.id)}>{k.name}</option>
            ))}
          </select>
        </label>
        <label className="grow">
          End user
          <input
            type="search"
            value={endUser}
            placeholder="end_user id"
            onChange={(e) => change(setEndUser, e.target.value)}
          />
        </label>
      </div>

      <Panel
        title={t("Requests")}
        hint={data ? `${num(total)} matching` : undefined}
        actions={
          <>
            {usage.loading && usage.data ? <Updating label="Refreshing usage…" /> : null}
            <button type="button" className="ghost" onClick={exportCsv} disabled={!total}>
              Export CSV
            </button>
          </>
        }
      >
        {usage.loading && !usage.data ? (
          <SkeletonTable rows={8} columns={9} />
        ) : usage.error ? (
          <ErrorNote error={usage.error} />
        ) : rows.length === 0 ? (
          <Empty title="No requests in this window">
            Try a wider window, or clear the key and end-user filters.
          </Empty>
        ) : (
          <>
            <table>
              <thead>
                <tr>
                  <th>When</th>
                  <th>Key</th>
                  <th>End user</th>
                  <th>Model</th>
                  <th>Provider</th>
                  <th className="right">Tokens</th>
                  <th className="right">Cost</th>
                  <th className="right">Latency</th>
                  <th>Status</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((row) => (
                  <tr key={row.id}>
                    <td className="muted" title={row.at}>{when(row.at)}</td>
                    <td>{row.key_name ?? row.key_id ?? "—"}</td>
                    <td className="muted">{row.end_user ?? "—"}</td>
                    <td className="mono">{row.model ?? "—"}</td>
                    <td className="muted">{row.provider ?? "—"}</td>
                    <td className="right">{num(row.total_tokens)}</td>
                    <td className="right">{usd(row.cost_usd)}</td>
                    <td className="right">{ms(row.latency_ms)}</td>
                    <td>
                      <Badge
                        tone={row.status === "error" ? "bad" : "good"}
                        title={row.error_message ?? row.request_id ?? undefined}
                      >
                        {row.status === "error" ? (row.error_code ?? "error") : "ok"}
                      </Badge>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
            <div className="pager">
              <span className="muted">
                Page {paged ? (data?.page ?? 0) + 1 : 1} · {num(rows.length)} of {num(total)} rows
              </span>
              <button
                type="button"
                className="ghost"
                disabled={!paged || page === 0}
                onClick={() => setPage((p) => Math.max(0, p - 1))}
              >
                Previous
              </button>
              <button
                type="button"
                className="ghost"
                disabled={!hasMore}
                onClick={() => setPage((p) => p + 1)}
              >
                Next
              </button>
            </div>
          </>
        )}
      </Panel>
    </>
  );
}
