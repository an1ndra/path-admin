import { useMemo, useState, type FormEvent } from "react";
import { useNavigate, useSearch } from "@tanstack/react-router";
import { api } from "../api";
import { useAsync } from "../useAsync";
import { useI18n } from "../i18n";
import { when } from "../format";
import { downloadCsv, stampedName, toCsv } from "../lib/csv";
import { Empty, Panel, SkeletonTable, Updating } from "../components/ui";
import { ErrorNote } from "../components/ErrorNote";
import type { AuditRow } from "../types";
import type { AuditSearch } from "../lib/search";

const LIMIT = 100;

function pretty(details: string | null | undefined): string {
  if (!details) return "";
  try {
    return JSON.stringify(JSON.parse(details), null, 2);
  } catch {
    return details;
  }
}

function preview(details: string | null | undefined): string {
  if (!details) return "—";
  return details.length > 90 ? `${details.slice(0, 90)}…` : details;
}

/** Every mutating admin action, with the actor behind it. Append-only and read-only. */
export function AuditPage() {
  const { t } = useI18n();
  const navigate = useNavigate();
  const search = useSearch({ strict: false }) as AuditSearch;
  const action = search.action ?? "";
  const page = search.page ?? 0;
  const [draft, setDraft] = useState(action);

  function go(nextAction: string, nextPage: number) {
    const params = new URLSearchParams();
    if (nextAction) params.set("action", nextAction);
    if (nextPage > 0) params.set("page", String(nextPage));
    const query = params.toString();
    navigate({ href: query ? `/audit?${query}` : "/audit" });
  }

  const params = new URLSearchParams({ limit: String(LIMIT), page: String(page) });
  if (action) params.set("action", action);
  const query = params.toString();
  const audit = useAsync(
    (signal) => api<AuditRow[]>(`/admin/audit?${query}`, { signal }),
    [query],
    `admin:audit:${query}`,
  );

  function apply(event: FormEvent) {
    event.preventDefault();
    setDraft(draft.trim());
    go(draft.trim(), 0);
  }

  const rows = audit.data ?? [];

  // Offer the actions already seen on this page as you type, instead of asking the
  // operator to remember exact names like "system-prompt.update".
  const knownActions = useMemo(
    () => [...new Set(rows.map((row) => row.action))].sort(),
    [rows],
  );

  function exportCsv() {
    const csv = toCsv<AuditRow>(
      [
        { key: t("at"), header: t("When"), value: (row) => row.at },
        { key: "actor", header: t("Actor"), value: (row) => row.actor },
        { key: "action", header: t("Action"), value: (row) => row.action },
        { key: "target", header: t("Target"), value: (row) => row.target },
        { key: "details", header: t("Details"), value: (row) => row.details },
      ],
      rows,
    );
    downloadCsv(stampedName(action ? `audit-${action.replace(/[^a-z0-9.-]+/gi, "-")}` : "audit"), csv);
  }

  return (
    <>
      <header className="page-head page-head-titled">
        <div className="page-head-titles">
          <h1>{t("Audit")}</h1>
          <p className="page-sub">
            {t(
              "Every write against the admin API: who did it, what changed and when. The log is append-only; credentials in the details are redacted before storage.",
            )}
          </p>
        </div>
        <button type="button" className="ghost" onClick={exportCsv} disabled={rows.length === 0}>
          {t("Export CSV")}
        </button>
      </header>

      <form className="page-toolbar" onSubmit={apply}>
        <label className="grow">
          {t("Exact action")}
          <input
            type="search"
            list="audit-actions"
            value={draft}
            placeholder="e.g. key.create, route.update, system-prompt.update"
            onChange={(e) => setDraft(e.target.value)}
          />
          <datalist id="audit-actions">
            {knownActions.map((name) => (
              <option key={name} value={name} />
            ))}
          </datalist>
        </label>
        <button type="submit" className="ghost">{t("Filter")}</button>
        {action ? (
          <button
            type="button"
            className="ghost"
            onClick={() => {
              setDraft("");
              go("", 0);
            }}
          >
            Clear
          </button>
        ) : null}
      </form>

      <Panel
        title={t("Admin audit")}
        hint={action ? t("action: {action}", { action }) : t("all actions")}
        actions={audit.loading && audit.data ? <Updating label={t("Refreshing audit…")} /> : undefined}
      >
        {audit.loading && !audit.data ? (
          <SkeletonTable rows={8} columns={5} />
        ) : audit.error ? (
          <ErrorNote error={audit.error} />
        ) : rows.length === 0 ? (
          <Empty title={t("No matching audit entries")}>
            {action ? t("Try a different action name, or clear the filter.") : t("No admin writes yet.")}
          </Empty>
        ) : (
          <>
            <table className="rc-table">
              <thead>
                <tr>
                  <th>{t("When")}</th>
                  <th>{t("Actor")}</th>
                  <th>{t("Action")}</th>
                  <th className="page-col-mid">{t("Target")}</th>
                  <th className="page-col-wide">{t("Details")}</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((row) => (
                  <tr key={row.id}>
                    <td className="muted" title={row.at} data-label={t("When")}>{when(row.at)}</td>
                    <td data-label={t("Actor")}>{row.actor}</td>
                    <td className="mono" data-label={t("Action")}>{row.action}</td>
                    <td className="muted page-col-mid" data-label={t("Target")}>{row.target ?? "—"}</td>
                    <td className="page-col-wide" data-label={t("Details")}>
                      {row.details ? (
                        <details>
                          <summary className="muted mono">{preview(row.details)}</summary>
                          <pre className="digest">{pretty(row.details)}</pre>
                        </details>
                      ) : (
                        <span className="muted">—</span>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
            <div className="pager">
              <span className="muted">Page {page + 1} · {rows.length} entries</span>
              <button
                type="button"
                className="ghost"
                disabled={page === 0}
                onClick={() => go(action, Math.max(0, page - 1))}
              >
                Previous
              </button>
              <button
                type="button"
                className="ghost"
                disabled={rows.length < LIMIT}
                onClick={() => go(action, page + 1)}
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
