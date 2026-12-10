import { useState } from "react";
import { useI18n } from "../i18n";
import { api, send } from "../api";
import { useAsync } from "../useAsync";
import { capabilities } from "../capabilities";
import { Badge, Empty, Panel, SkeletonTable, Updating } from "../components/ui";
import { ConfirmDialog } from "../components/ConfirmDialog";
import { Dialog } from "../components/Dialog";
import { ErrorNote } from "../components/ErrorNote";
import { when } from "../format";

interface DeletedRow {
  id: number;
  entity_type: string;
  entity_id: string;
  entity_label?: string | null;
  actor?: string | null;
  source: string;
  storage: string;
  deleted_at: string;
  restored_at?: string | null;
  restored_entity_id?: string | null;
}

const TYPE_LABELS: Record<string, string> = {
  provider: "Provider",
  route: "Route",
  key: "Client key",
  token: "Admin token",
  project: "Project",
  alias: "Alias",
  ip_rule: "IP rule",
  mcp_server: "MCP server",
  mcp_catalogue: "MCP catalogue entry",
  admin_user: "User",
};

/**
 * The recycle bin: everything deleted or revoked through the console, the API
 * or an agent was snapshotted first. Restoring recreates the record from its
 * snapshot (providers bring their routes back); purging deletes the snapshot
 * for good.
 */
export function DeletedPage() {
  const { t } = useI18n();
  const caps = useAsync(capabilities, [], "admin:capabilities");
  const canWrite = caps.data?.can_write !== false;
  const readOnlyHint = canWrite ? undefined : t("This token is read-only");

  const [typeFilter, setTypeFilter] = useState("");
  const [includeRestored, setIncludeRestored] = useState(false);
  const [note, setNote] = useState<string | null>(null);
  const [restoreTarget, setRestoreTarget] = useState<DeletedRow | null>(null);
  const [purgeTarget, setPurgeTarget] = useState<DeletedRow | null>(null);
  const [busy, setBusy] = useState(false);
  const [actionError, setActionError] = useState<unknown>(null);
  const [viewRow, setViewRow] = useState<DeletedRow | null>(null);
  const [viewPayload, setViewPayload] = useState<string | null>(null);

  const query =
    "/admin/deleted?limit=200"
    + (typeFilter ? `&entity_type=${encodeURIComponent(typeFilter)}` : "")
    + `&include_restored=${includeRestored}`;
  const rows = useAsync(() => api<DeletedRow[]>(query), [query], "admin:deleted:" + query);

  async function restore(row: DeletedRow) {
    setBusy(true);
    setActionError(null);
    try {
      await send(`POST`, `/admin/deleted/${row.id}/restore`);
      setNote(t("Restored {label}.", { label: row.entity_label ?? row.entity_id }));
      setRestoreTarget(null);
      await rows.reload();
    } catch (e) {
      setActionError(e);
    } finally {
      setBusy(false);
    }
  }

  async function purge(row: DeletedRow) {
    setBusy(true);
    setActionError(null);
    try {
      await send(`DELETE`, `/admin/deleted/${row.id}`);
      setNote(t("Purged {label} permanently.", { label: row.entity_label ?? row.entity_id }));
      setPurgeTarget(null);
      await rows.reload();
    } catch (e) {
      setActionError(e);
    } finally {
      setBusy(false);
    }
  }

  async function view(row: DeletedRow) {
    setViewRow(row);
    setViewPayload(null);
    try {
      const detail = await api<{ payload?: unknown }>(`/admin/deleted/${row.id}`);
      setViewPayload(
        detail.payload == null ? t("No payload stored.") : JSON.stringify(detail.payload, null, 2),
      );
    } catch (e) {
      setViewPayload(e instanceof Error ? e.message : "Failed");
    }
  }

  const list = rows.data ?? [];

  return (
    <>
      <header className="page-head page-head-titled">
        <div className="page-head-titles">
          <h1>{t("Trash")}</h1>
          <p className="page-sub">
            {t(
              "Everything deleted or revoked through the console, the API or an agent was snapshotted first, so mistakes can be undone. Restore recreates the record from its snapshot; purge deletes the snapshot forever.",
            )}
          </p>
        </div>
      </header>
      {note ? <p className="note">{note}</p> : null}

      <div className="page-toolbar">
        <label>
          <span>{t("Type")}</span>
          <select value={typeFilter} onChange={(e) => setTypeFilter(e.target.value)}>
            <option value="">{t("All types")}</option>
            {Object.entries(TYPE_LABELS).map(([value, label]) => (
              <option key={value} value={value}>{t(label)}</option>
            ))}
          </select>
        </label>
        <label className="toolbar-check">
          <input
            type="checkbox"
            checked={includeRestored}
            onChange={(e) => setIncludeRestored(e.target.checked)}
          />
          {t("Show restored")}
        </label>
      </div>

      <Panel
        title={t("Deleted records")}
        hint={rows.data ? t("{count} shown", { count: list.length }) : undefined}
        actions={rows.loading && rows.data ? <Updating label={t("Refreshing…")} /> : undefined}
      >
        {rows.loading && !rows.data ? (
          <SkeletonTable rows={5} columns={6} />
        ) : rows.error ? (
          <ErrorNote error={rows.error} />
        ) : list.length === 0 ? (
          <Empty title={t("Nothing in the trash")}>
            {t("Deleted and revoked records will appear here with a restore option.")}
          </Empty>
        ) : (
          <table className="rc-table trash-table">
            <colgroup>
              <col style={{ width: "10%" }} />
              <col style={{ width: "22%" }} />
              <col style={{ width: "16%" }} />
              <col style={{ width: "8%" }} />
              <col style={{ width: "10%" }} />
              <col style={{ width: "9%" }} />
              <col style={{ width: "9%" }} />
              <col style={{ width: "16%" }} />
            </colgroup>
            <thead>
              <tr>
                <th>{t("Type")}</th>
                <th>{t("Name")}</th>
                <th>{t("Deleted by")}</th>
                <th>{t("Source")}</th>
                <th>{t("Deleted at")}</th>
                <th>{t("Storage")}</th>
                <th>{t("Status")}</th>
                <th />
              </tr>
            </thead>
            <tbody>
              {list.map((row) => (
                <tr key={row.id}>
                  <td data-label={t("Type")}>
                    <Badge tone="neutral">{t(TYPE_LABELS[row.entity_type] ?? row.entity_type)}</Badge>
                  </td>
                  <td className="page-trunc" title={row.entity_label ?? row.entity_id} data-label={t("Name")}>{row.entity_label ?? row.entity_id}</td>
                  <td className="muted page-trunc" title={row.actor ?? ""} data-label={t("Deleted by")}>{row.actor ?? "—"}</td>
                  <td className="muted" data-label={t("Source")}>{row.source}</td>
                  <td className="muted" title={row.deleted_at} data-label={t("Deleted at")}>{when(row.deleted_at)}</td>
                  <td className="muted" data-label={t("Storage")}>{row.storage}</td>
                  <td data-label={t("Status")}>
                    {row.restored_at ? (
                      <Badge tone="good">{t("restored")}</Badge>
                    ) : (
                      <span className="muted">—</span>
                    )}
                  </td>
                  <td className="actions">
                    <button type="button" className="ghost" onClick={() => void view(row)}>
                      {t("View")}
                    </button>
                    {!row.restored_at ? (
                      <>
                        <button
                          type="button"
                          className="ghost"
                          disabled={!canWrite}
                          title={readOnlyHint}
                          onClick={() => { setActionError(null); setRestoreTarget(row); }}
                        >
                          {t("Restore")}
                        </button>
                        <button
                          type="button"
                          className="danger"
                          disabled={!canWrite}
                          title={readOnlyHint}
                          onClick={() => { setActionError(null); setPurgeTarget(row); }}
                        >
                          {t("Purge")}
                        </button>
                      </>
                    ) : null}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </Panel>

      {viewRow ? (
        <Dialog
          title={t("Snapshot")}
          lede={`${t(TYPE_LABELS[viewRow.entity_type] ?? viewRow.entity_type)} · ${viewRow.entity_label ?? viewRow.entity_id} · ${t("deleted {when} by {actor}", { when: when(viewRow.deleted_at), actor: viewRow.actor ?? "—" })}`}
          onClose={() => setViewRow(null)}
          actions={
            <button type="button" className="dlg-secondary" onClick={() => setViewRow(null)}>
              {t("Close")}
            </button>
          }
        >
          <pre className="digest">{viewPayload ?? "…"}</pre>
        </Dialog>
      ) : null}

      {restoreTarget ? (
        <ConfirmDialog
          title={t("Restore {label}?", { label: restoreTarget.entity_label ?? restoreTarget.entity_id })}
          lede={t("The record is recreated from its snapshot, exactly as it was when deleted.")}
          confirmLabel={t("Restore")}
          tone="primary"
          busy={busy}
          error={actionError}
          onConfirm={() => void restore(restoreTarget)}
          onClose={() => { if (!busy) setRestoreTarget(null); }}
        />
      ) : null}

      {purgeTarget ? (
        <ConfirmDialog
          title={t("Purge {label} permanently?", { label: purgeTarget.entity_label ?? purgeTarget.entity_id })}
          lede={t("The snapshot is deleted for good. After this, the record cannot be restored from Trash.")}
          confirmLabel={t("Purge permanently")}
          requireText={purgeTarget.entity_label ?? purgeTarget.entity_id}
          busy={busy}
          error={actionError}
          onConfirm={() => void purge(purgeTarget)}
          onClose={() => { if (!busy) setPurgeTarget(null); }}
        />
      ) : null}
    </>
  );
}
