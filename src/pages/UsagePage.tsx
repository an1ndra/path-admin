import { useEffect, useState } from "react";
import { useNavigate, useSearch } from "@tanstack/react-router";
import { api, download } from "../api";
import { useAsync } from "../useAsync";
import { useDebounced } from "../hooks";
import { useI18n } from "../i18n";
import { ms, num, usd, when } from "../format";
import { Badge, Empty, Panel, SkeletonTable, Updating } from "../components/ui";
import { ErrorNote } from "../components/ErrorNote";
import type { KeyRow, UsagePage as UsagePageData } from "../types";
import type { UsageSearch } from "../lib/search";

const RANGES = ["1h", "24h", "48h", "3d", "7d", "30d"];

/**
 * The full usage browser. The dashboard shows a slice; this page pages through the
 * stored rows and exports exactly the filtered set as CSV.
 *
 * Filters live in the URL, so "failed calls for key 7" is a link someone can paste
 * into a ticket, and the browser's back button undoes a filter change.
 */
export function UsagePage() {
  const { t } = useI18n();
  const navigate = useNavigate();
  const search = useSearch({ strict: false }) as UsageSearch;

  const range = search.window ?? "24h";
  const keyId = search.keyId ?? "";
  const endUser = search.endUser ?? "";
  const page = search.page ?? 0;
  const limit = 50;

  // The text box is local and debounced; the URL is written once the typing settles.
  const [endUserDraft, setEndUserDraft] = useState(endUser);
  const debouncedEndUser = useDebounced(endUserDraft, 350);
  const [note, setNote] = useState<string | null>(null);

  function update(patch: Partial<UsageSearch>) {
    const merged = { window: range, keyId, endUser, ...patch };
    const params = new URLSearchParams();
    if (merged.window && merged.window !== "24h") params.set("window", merged.window);
    if (merged.keyId) params.set("keyId", merged.keyId);
    if (merged.endUser) params.set("endUser", merged.endUser);
    const nextPage = patch.page ?? 0;
    if (nextPage > 0) params.set("page", String(nextPage));
    const query = params.toString();
    navigate({ href: query ? `/usage?${query}` : "/usage" });
  }

  // Keep the box in sync when the URL changes underneath us (back button, a link).
  useEffect(() => {
    setEndUserDraft(endUser);
  }, [endUser]);

  useEffect(() => {
    if (debouncedEndUser !== endUser) update({ endUser: debouncedEndUser, page: 0 });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [debouncedEndUser]);

  const keys = useAsync((signal) => api<KeyRow[]>("/admin/keys", { signal }), [], "admin:keys");

  const query = new URLSearchParams({ window: range, limit: String(limit), page: String(page) });
  if (keyId) query.set("keyId", keyId);
  if (endUser.trim()) query.set("endUser", endUser.trim());
  const queryString = query.toString();
  const usage = useAsync(
    (signal) => api<UsagePageData>(`/admin/usage?${queryString}`, { signal }),
    [queryString],
    `admin:usage:${queryString}`,
  );

  async function exportCsv() {
    setNote(null);
    const exportParams = new URLSearchParams({ window: range });
    if (keyId) exportParams.set("keyId", keyId);
    if (endUser.trim()) exportParams.set("endUser", endUser.trim());
    try {
      await download(`/admin/usage/export?${exportParams.toString()}`);
      setNote("CSV export started.");
    } catch (e) {
      setNote(e instanceof Error ? e.message : t("Export failed"));
    }
  }

  const data = usage.data;
  const rows = data?.data ?? [];
  // Older gateways do not return paging metadata; keep the page readable but do not
  // pretend Next works when the server ignores `page`.
  const paged = data != null && typeof data.total === "number";
  const total = paged ? (data?.total ?? rows.length) : rows.length;
  const hasMore = paged ? (data?.has_more ?? false) : false;
  const filtered = Boolean(keyId || endUser.trim() || range !== "24h");

  return (
    <>
      <header className="page-head page-head-titled">
        <div className="page-head-titles">
          <h1>{t("Usage")}</h1>
          <p className="page-sub">
            {t(
              "Every stored request, newest first. Filter by key, end user or window, then page through the result or export exactly that set.",
            )}
          </p>
        </div>
        {filtered ? (
          <button type="button" className="ghost" onClick={() => navigate({ href: "/usage" })}>
            Clear filters
          </button>
        ) : null}
      </header>
      {note ? <p className="note">{note}</p> : null}

      <div className="page-toolbar">
        <label>
          Window
          <select value={range} onChange={(e) => update({ window: e.target.value, page: 0 })}>
            {RANGES.map((r) => (
              <option key={r} value={r}>{r}</option>
            ))}
          </select>
        </label>
        <label>
          {t("Client key")}
          <select value={keyId} onChange={(e) => update({ keyId: e.target.value, page: 0 })}>
            <option value="">{t("all keys")}</option>
            {(keys.data ?? []).map((k) => (
              <option key={k.id} value={String(k.id)}>{k.name}</option>
            ))}
          </select>
        </label>
        <label className="grow">
          {t("End user")}
          <input
            type="search"
            value={endUserDraft}
            placeholder={t("end_user id")}
            onChange={(e) => setEndUserDraft(e.target.value)}
          />
        </label>
      </div>

      <Panel
        title={t("Requests")}
        hint={data ? `${num(total)} ${t("matching")}` : undefined}
        actions={
          <>
            {usage.loading && usage.data ? <Updating label={t("Refreshing usage…")} /> : null}
            <button type="button" className="ghost" onClick={exportCsv} disabled={!total}>
              {t("Export CSV")}
            </button>
          </>
        }
      >
        {usage.loading && !usage.data ? (
          <SkeletonTable rows={8} columns={9} />
        ) : usage.error ? (
          <ErrorNote error={usage.error} />
        ) : rows.length === 0 ? (
          <Empty title={t("No requests in this window")}>
            {t("Try a wider window, or clear the key and end-user filters.")}
          </Empty>
        ) : (
          <>
            <table className="rc-table">
              <thead>
                <tr>
                  <th>{t("When")}</th>
                  <th>{t("Key")}</th>
                  <th className="page-col-wide">{t("End user")}</th>
                  <th>{t("Model")}</th>
                  <th className="page-col-mid">{t("Provider")}</th>
                  <th className="right page-col-wide">{t("Tokens")}</th>
                  <th className="right">{t("Cost")}</th>
                  <th className="right page-col-mid">{t("Latency")}</th>
                  <th>{t("Status")}</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((row) => (
                  <tr key={row.id}>
                    <td className="muted" title={row.at} data-label={t("When")}>{when(row.at)}</td>
                    <td data-label={t("Key")}>{row.key_name ?? row.key_id ?? "—"}</td>
                    <td className="muted page-col-wide" data-label={t("End user")}>
                      {row.end_user ? (
                        <a className="link" href={`/usage?endUser=${encodeURIComponent(row.end_user)}`}>
                          {row.end_user}
                        </a>
                      ) : (
                        "—"
                      )}
                    </td>
                    <td className="mono page-trunc" title={row.model ?? ""} data-label={t("Model")}>{row.model ?? "—"}</td>
                    <td className="muted page-col-mid" data-label={t("Provider")}>{row.provider ?? "—"}</td>
                    <td className="right page-col-wide" data-label={t("Tokens")}>{num(row.total_tokens)}</td>
                    <td className="right" data-label={t("Cost")}>{usd(row.cost_usd)}</td>
                    <td className="right page-col-mid" data-label={t("Latency")}>{ms(row.latency_ms)}</td>
                    <td data-label={t("Status")}>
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
                onClick={() => update({ page: Math.max(0, page - 1) })}
              >
                Previous
              </button>
              <button
                type="button"
                className="ghost"
                disabled={!hasMore}
                onClick={() => update({ page: page + 1 })}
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
