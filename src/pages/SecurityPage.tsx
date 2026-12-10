import { useMemo, useState } from "react";
import { api } from "../api";
import { useAsync } from "../useAsync";
import { useI18n } from "../i18n";
import { when } from "../format";
import { downloadCsv, stampedName, toCsv } from "../lib/csv";
import { Badge, Empty, Panel, SkeletonTable, Updating } from "../components/ui";
import { ErrorNote } from "../components/ErrorNote";
import type { UsagePage as UsagePageData } from "../types";

/** Per-request attribution: which key, from which address, with which user agent. */
export function SecurityPage() {
  const { t } = useI18n();
  const [query, setQuery] = useState("");
  const usage = useAsync(
    (signal) => api<UsagePageData>("/admin/usage?window=24h&limit=200", { signal }),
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

  function exportCsv() {
    const csv = toCsv(
      [
        { key: t("at"), header: t("When"), value: (row) => row.at },
        { key: "key", header: t("Key"), value: (row) => row.key_name ?? row.key_id },
        { key: "ip", header: t("Client IP"), value: (row) => row.client_ip },
        { key: "ua", header: t("User agent"), value: (row) => row.user_agent },
        { key: "model", header: t("Model"), value: (row) => row.model },
        { key: "status", header: t("Status"), value: (row) => row.status },
        { key: "error", header: t("Error"), value: (row) => row.error_code ?? row.error_message },
        { key: "request", header: t("Request id"), value: (row) => row.request_id },
        { key: "end_user", header: t("End user"), value: (row) => row.end_user },
        { key: "cost", header: "Cost USD", value: (row) => row.cost_usd },
      ],
      rows,
    );
    downloadCsv(stampedName("security"), csv);
  }

  return (
    <>
      <header className="page-head page-head-titled">
        <div className="page-head-titles">
          <h1>{t("Security")}</h1>
          <p className="page-sub">
            {t(
              "Recent API calls with the key, client address and user agent that made them. Addresses can be WARP/tunnel private addresses when the caller is on Cloudflare.",
            )}
          </p>
        </div>
        <button type="button" className="ghost" onClick={exportCsv} disabled={rows.length === 0}>
          {t("Export CSV")}
        </button>
      </header>

      <div className="page-toolbar">
        <label className="grow">
          Filter
          <input
            type="search"
            value={query}
            placeholder={t("key, IP, user agent, model or request id")}
            onChange={(e) => setQuery(e.target.value)}
          />
        </label>
      </div>

      <Panel
        title={t("Recent API calls")}
        hint={t("{count} shown · last 24h", { count: rows.length })}
        actions={usage.loading && usage.data ? <Updating label={t("Refreshing…")} /> : undefined}
      >
        {usage.loading && !usage.data ? (
          <SkeletonTable rows={8} columns={7} />
        ) : usage.error ? (
          <ErrorNote error={usage.error} />
        ) : rows.length === 0 ? (
          <Empty title={t("No matching calls")}>
            {t("Try a wider window on the Usage page, or clear the filter.")}
          </Empty>
        ) : (
          <table className="rc-table">
            <thead>
              <tr>
                <th>{t("When")}</th>
                <th>{t("Key")}</th>
                <th>{t("Client IP")}</th>
                <th>{t("User agent")}</th>
                <th className="page-col-mid">{t("Model")}</th>
                <th>{t("Status")}</th>
                <th className="page-col-wide">{t("Request")}</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((row) => (
                <tr key={row.id}>
                  <td className="muted" title={row.at} data-label={t("When")}>{when(row.at)}</td>
                  <td data-label={t("Key")}>{row.key_name ?? row.key_id ?? "—"}</td>
                  <td className="mono" data-label={t("Client IP")}>{row.client_ip ?? "—"}</td>
                  <td className="muted page-trunc" title={row.user_agent ?? ""} data-label={t("User agent")}>
                    {row.user_agent ?? "—"}
                  </td>
                  <td className="mono page-col-mid" data-label={t("Model")}>{row.model ?? "—"}</td>
                  <td data-label={t("Status")}>
                    <Badge tone={row.status === "error" ? "bad" : "good"}>
                      {row.status === "error" ? (row.error_code ?? "error") : "ok"}
                    </Badge>
                  </td>
                  <td className="muted mono page-col-wide" title={row.request_id ?? ""} data-label={t("Request")}>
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
