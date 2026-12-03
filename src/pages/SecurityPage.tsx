import { useMemo, useState } from "react";
import { api } from "../api";
import { useAsync } from "../useAsync";
import { useI18n } from "../i18n";
import { when } from "../format";
import { Badge, Empty, Panel, SkeletonTable, Updating } from "../components/ui";
import { ErrorNote } from "../components/ErrorNote";
import type { UsagePage as UsagePageData } from "../types";

/** Per-request attribution: which key, from which address, with which user agent. */
export function SecurityPage() {
  const { t } = useI18n();
  const [query, setQuery] = useState("");
  const usage = useAsync(
    () => api<UsagePageData>("/admin/usage?window=24h&limit=200"),
    [],
    "admin:security",
  );

  const rows = useMemo(() => {
    const needle = query.trim().toLowerCase();
    const all = usage.data?.data ?? [];
    if (!needle) return all;
    return all.filter((row) =>
      [row.key_name, row.client_ip, row.user_agent, row.model, row.request_id]
        .filter(Boolean)
        .some((value) => String(value).toLowerCase().includes(needle)));
  }, [usage.data, query]);

  return (
    <>
      <header className="page-head page-head-titled">
        <div className="page-head-titles">
          <h1>{t("Security")}</h1>
          <p className="page-sub">
            Recent API calls with the key, client address and user agent that made them.
            Addresses can be WARP/tunnel private addresses when the caller is on Cloudflare.
          </p>
        </div>
      </header>

      <div className="page-toolbar">
        <label className="grow">
          Filter
          <input
            type="search"
            value={query}
            placeholder="key, IP, user agent, model or request id"
            onChange={(e) => setQuery(e.target.value)}
          />
        </label>
      </div>

      <Panel
        title={t("Recent API calls")}
        hint={`${rows.length} shown · last 24h`}
        actions={usage.loading && usage.data ? <Updating label="Refreshing…" /> : undefined}
      >
        {usage.loading && !usage.data ? (
          <SkeletonTable rows={8} columns={7} />
        ) : usage.error ? (
          <ErrorNote error={usage.error} />
        ) : rows.length === 0 ? (
          <Empty title="No matching calls">
            Try a wider window on the Usage page, or clear the filter.
          </Empty>
        ) : (
          <table>
            <thead>
              <tr>
                <th>When</th>
                <th>Key</th>
                <th>Client IP</th>
                <th>User agent</th>
                <th>Model</th>
                <th>Status</th>
                <th>Request</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((row) => (
                <tr key={row.id}>
                  <td className="muted" title={row.at}>{when(row.at)}</td>
                  <td>{row.key_name ?? row.key_id ?? "—"}</td>
                  <td className="mono">{row.client_ip ?? "—"}</td>
                  <td className="muted page-trunc" title={row.user_agent ?? ""}>
                    {row.user_agent ?? "—"}
                  </td>
                  <td className="mono">{row.model ?? "—"}</td>
                  <td>
                    <Badge tone={row.status === "error" ? "bad" : "good"}>
                      {row.status === "error" ? (row.error_code ?? "error") : "ok"}
                    </Badge>
                  </td>
                  <td className="muted mono" title={row.request_id ?? ""}>
                    {row.request_id ? row.request_id.slice(0, 8) : "—"}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </Panel>
    </>
  );
}
