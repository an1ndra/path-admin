import { useState, type FormEvent } from "react";
import { api } from "../api";
import { useAsync } from "../useAsync";
import { useI18n } from "../i18n";
import { when } from "../format";
import { Empty, Panel, SkeletonTable, Updating } from "../components/ui";
import { ErrorNote } from "../components/ErrorNote";
import type { AuditRow } from "../types";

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
  const [draft, setDraft] = useState("");
  const [action, setAction] = useState("");
  const [page, setPage] = useState(0);

  const params = new URLSearchParams({ limit: String(LIMIT), page: String(page) });
  if (action) params.set("action", action);
  const query = params.toString();
  const audit = useAsync(
    () => api<AuditRow[]>(`/admin/audit?${query}`),
    [query],
    `admin:audit:${query}`,
  );

  function apply(event: FormEvent) {
    event.preventDefault();
    setAction(draft.trim());
    setPage(0);
  }

  const rows = audit.data ?? [];

  return (
    <>
      <header className="page-head page-head-titled">
        <div className="page-head-titles">
          <h1>{t("Audit")}</h1>
          <p className="page-sub">
            Every write against the admin API: who did it, what changed and when. The log is
            append-only; credentials in the details are redacted before storage.
          </p>
        </div>
      </header>

      <form className="page-toolbar" onSubmit={apply}>
        <label className="grow">
          Exact action
          <input
            type="search"
            value={draft}
            placeholder="e.g. key.create, route.update, system-prompt.update"
            onChange={(e) => setDraft(e.target.value)}
          />
        </label>
        <button type="submit" className="ghost">Filter</button>
        {action ? (
          <button
            type="button"
            className="ghost"
            onClick={() => {
              setDraft("");
              setAction("");
              setPage(0);
            }}
          >
            Clear
          </button>
        ) : null}
      </form>

      <Panel
        title={t("Admin audit")}
        hint={action ? `action: ${action}` : "all actions"}
        actions={audit.loading && audit.data ? <Updating label="Refreshing audit…" /> : undefined}
      >
        {audit.loading && !audit.data ? (
          <SkeletonTable rows={8} columns={5} />
        ) : audit.error ? (
          <ErrorNote error={audit.error} />
        ) : rows.length === 0 ? (
          <Empty title="No matching audit entries">
            {action ? "Try a different action name, or clear the filter." : "No admin writes yet."}
          </Empty>
        ) : (
          <>
            <table>
              <thead>
                <tr>
                  <th>When</th>
                  <th>Actor</th>
                  <th>Action</th>
                  <th>Target</th>
                  <th>Details</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((row) => (
                  <tr key={row.id}>
                    <td className="muted" title={row.at}>{when(row.at)}</td>
                    <td>{row.actor}</td>
                    <td className="mono">{row.action}</td>
                    <td className="muted">{row.target ?? "—"}</td>
                    <td>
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
                onClick={() => setPage((p) => Math.max(0, p - 1))}
              >
                Previous
              </button>
              <button
                type="button"
                className="ghost"
                disabled={rows.length < LIMIT}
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
