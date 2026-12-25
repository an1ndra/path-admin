import { useState } from "react";
import { Button, Card, Checkbox, Chip, Input, Table } from "@heroui/react";
import { useI18n } from "../i18n";
import { useToast } from "../components/Toast";
import { api, send } from "../api";
import { useAsync } from "../useAsync";
import { capabilities } from "../capabilities";
import { SkeletonTable, Updating } from "../components/ui";
import { ConfirmDialog } from "../components/ConfirmDialog";
import { Dialog } from "../components/Dialog";
import { ErrorNote } from "../components/ErrorNote";
import { when } from "../format";
import { Check, Eye, Info, RefreshCw, Trash2 } from "../components/icons";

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
  const toast = useToast();
  const caps = useAsync(capabilities, [], "admin:capabilities");
  const canWrite = caps.data?.can_write !== false;
  const readOnlyHint = canWrite ? undefined : t("This token is read-only");

  const [typeFilter, setTypeFilter] = useState("");
  const [includeRestored, setIncludeRestored] = useState(false);
  const [restoreTarget, setRestoreTarget] = useState<DeletedRow | null>(null);
  const [purgeTarget, setPurgeTarget] = useState<DeletedRow | null>(null);
  const [busy, setBusy] = useState(false);
  const [actionError, setActionError] = useState<unknown>(null);
  const [viewRow, setViewRow] = useState<DeletedRow | null>(null);
  const [viewPayload, setViewPayload] = useState<string | null>(null);
  const [search, setSearch] = useState("");
  const [page, setPage] = useState(0);
  const [emptyOpen, setEmptyOpen] = useState(false);
  const PAGE_SIZE = 8;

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
      toast.success(t("Restored {label}.", { label: row.entity_label ?? row.entity_id }));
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
      toast.success(t("Purged {label} permanently.", { label: row.entity_label ?? row.entity_id }));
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
  const loaded = Boolean(rows.data);
  const activeTrash = list.filter((row) => !row.restored_at).length;
  const restoredCount = list.filter((row) => row.restored_at).length;
  const now = Date.now();
  const ageDays = (iso: string) => Math.max(0, Math.floor((now - new Date(iso).getTime()) / 86_400_000));
  const oldest = list
    .filter((row) => !row.restored_at)
    .map((row) => row.deleted_at)
    .sort()[0];
  const oldestDays = oldest ? ageDays(oldest) : 0;
  const needle = search.trim().toLowerCase();
  const typeCounts = new Map<string, number>();
  for (const row of list) typeCounts.set(row.entity_type, (typeCounts.get(row.entity_type) ?? 0) + 1);
  const filtered = list.filter((row) => {
    if (typeFilter && row.entity_type !== typeFilter) return false;
    if (!needle) return true;
    return `${row.entity_label ?? ""} ${row.entity_id} ${row.entity_type} ${row.actor ?? ""} ${row.source}`
      .toLowerCase()
      .includes(needle);
  });
  const pageCount = Math.max(1, Math.ceil(filtered.length / PAGE_SIZE));
  const currentPage = Math.min(page, pageCount - 1);
  const pagedRows = filtered.slice(currentPage * PAGE_SIZE, (currentPage + 1) * PAGE_SIZE);
  const firstShown = filtered.length === 0 ? 0 : currentPage * PAGE_SIZE + 1;
  const lastShown = Math.min(filtered.length, (currentPage + 1) * PAGE_SIZE);
  const pageNumbers = Array.from({ length: Math.min(pageCount, 3) }, (_, index) => index);

  async function emptyTrash() {
    setBusy(true);
    setActionError(null);
    try {
      const targets = list.filter((row) => !row.restored_at);
      for (const row of targets) {
        await send("DELETE", `/admin/deleted/${row.id}`);
      }
      toast.success(t("Purged {count} records permanently.", { count: targets.length }));
      setEmptyOpen(false);
      await rows.reload();
    } catch (e) {
      setActionError(e);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="flex flex-col gap-4">
      <header className="mb-0 flex flex-wrap items-start justify-between gap-3">
        <div className="flex min-w-0 flex-col gap-1.5">
          <h1 className="m-0 text-[28px] font-medium leading-tight  text-foreground">
            {t("Trash")}
          </h1>
          <p className="m-0 max-w-[74ch] text-[13px] leading-relaxed text-muted">
            {t("Soft-deleted keys, routes and providers. Items are permanently removed after 30 days.")}
          </p>
        </div>
        <div className="ml-auto flex flex-wrap items-center gap-2">
          <span title={readOnlyHint} className="inline-flex">
            <Button
              type="button"
              variant="danger-soft"
              className="h-9 rounded-[10px] bg-danger-soft px-4 text-[13px] font-medium text-danger"
              onPress={() => {
                setActionError(null);
                setEmptyOpen(true);
              }}
              isDisabled={!canWrite || activeTrash === 0}
            >
              {t("Empty trash")}
            </Button>
          </span>
        </div>
      </header>

      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <StatCard
          label={t("Items in trash")}
          value={loaded ? activeTrash.toLocaleString() : "—"}
          sub={t("auto-purge enabled")}
          icon={<Trash2 size={15} />}
          tone="warning"
        />
        <StatCard
          label={t("Oldest item")}
          value={loaded ? t("{count} days", { count: oldestDays }) : "—"}
          sub={t("purges in {count} days", { count: Math.max(0, 30 - oldestDays) })}
          icon={<Info size={15} />}
          tone="accent"
        />
        <StatCard
          label={t("Auto-purge")}
          value="30 days"
          sub={t("after deletion")}
          icon={<RefreshCw size={15} />}
          tone="accent"
        />
        <StatCard
          label={t("Restorable")}
          value={loaded ? activeTrash.toLocaleString() : "—"}
          sub={t("full data intact")}
          icon={<Check size={15} />}
          tone="success"
        />
      </div>

      <Card className="gap-0 overflow-hidden rounded-2xl border border-separator bg-surface p-0 text-foreground shadow-surface">
        <div className="flex flex-wrap items-center gap-2.5 px-5 pb-3.5 pt-5">
          <Input
            type="search"
            variant="secondary"
            value={search}
            onChange={(e) => {
              setSearch(e.target.value);
              setPage(0);
            }}
            placeholder={t("Search deleted items…")}
            aria-label={t("Search deleted items")}
            className="h-9 w-[268px] max-w-full rounded-xl text-[13px]"
          />
          <div
            className="inline-flex h-9 flex-wrap items-center gap-0.5 rounded-xl bg-default-soft p-1"
            role="group"
            aria-label={t("Filter by type")}
          >
            <Button
              type="button"
              size="sm"
              variant="ghost"
              aria-pressed={typeFilter === ""}
              className={
                typeFilter === ""
                  ? "h-7 min-w-0 rounded-lg bg-accent-soft px-3 text-xs font-medium text-accent-soft-foreground"
                  : "h-7 min-w-0 rounded-lg px-3 text-xs font-normal text-muted data-[hover=true]:bg-surface-secondary data-[hover=true]:text-foreground"
              }
              onPress={() => {
                setTypeFilter("");
                setPage(0);
              }}
            >
              {t("All")} {list.length}
            </Button>
            {[...typeCounts.entries()].map(([type, count]) => (
              <Button
                key={type}
                type="button"
                size="sm"
                variant="ghost"
                aria-pressed={typeFilter === type}
                className={
                  typeFilter === type
                    ? "h-7 min-w-0 rounded-lg bg-accent-soft px-3 text-xs font-medium text-accent-soft-foreground"
                    : "h-7 min-w-0 rounded-lg px-3 text-xs font-normal text-muted data-[hover=true]:bg-surface-secondary data-[hover=true]:text-foreground"
                }
                onPress={() => {
                  setTypeFilter(type);
                  setPage(0);
                }}
              >
                {t(TYPE_LABELS[type] ?? type)} {count}
              </Button>
            ))}
          </div>
          <Checkbox isSelected={includeRestored} onChange={setIncludeRestored} variant="secondary">
            <Checkbox.Content>
              <Checkbox.Control>
                <Checkbox.Indicator />
              </Checkbox.Control>
              <span className="text-xs text-muted">{t("Show restored")}{restoredCount > 0 ? ` (${restoredCount})` : ""}</span>
            </Checkbox.Content>
          </Checkbox>
          <div className="ml-auto flex items-center gap-2 text-xs text-muted">
            {rows.loading && rows.data ? <Updating label={t("Refreshing…")} /> : null}
            <span>{t("Items older than 30 days purge automatically")}</span>
          </div>
        </div>

        {rows.loading && !rows.data ? (
          <SkeletonTable rows={6} columns={6} />
        ) : rows.error ? (
          <ErrorNote error={rows.error} />
        ) : list.length === 0 ? (
          <div className="flex flex-col items-center gap-1 px-5 py-10 text-center">
            <p className="text-sm font-medium text-foreground">{t("Nothing in the trash")}</p>
            <p className="max-w-md text-sm text-muted">
              {t("Deleted and revoked records will appear here with a restore option.")}
            </p>
          </div>
        ) : filtered.length === 0 ? (
          <div className="flex flex-col items-center gap-1 px-5 py-10 text-center">
            <p className="text-sm font-medium text-foreground">{t("No matching items")}</p>
            <Button
              type="button"
              variant="ghost"
              size="sm"
              onPress={() => {
                setSearch("");
                setTypeFilter("");
              }}
            >
              {t("Clear filters")}
            </Button>
          </div>
        ) : (
          <>
            <Table>
              <Table.ScrollContainer>
                <Table.Content aria-label={t("Deleted records")} className="min-w-[980px]">
                  <Table.Header className="bg-surface-secondary [&_th]:h-10 [&_th]:py-2 [&_th]:text-xs [&_th]:font-normal [&_th]:text-muted [&_th:first-child]:rounded-l-full [&_th:last-child]:rounded-r-full">
                    <Table.Column isRowHeader>{t("Item")}</Table.Column>
                    <Table.Column>{t("Type")}</Table.Column>
                    <Table.Column>{t("Deleted")}</Table.Column>
                    <Table.Column>{t("Deleted by")}</Table.Column>
                    <Table.Column>{t("Auto-purge")}</Table.Column>
                    <Table.Column className="w-[166px] text-right">{t("Actions")}</Table.Column>
                  </Table.Header>
                  <Table.Body>
                    {pagedRows.map((row) => {
                      const purgeAt = new Date(new Date(row.deleted_at).getTime() + 30 * 86_400_000).toISOString();
                      return (
                        <Table.Row key={row.id} id={String(row.id)}>
                          <Table.Cell>
                            <Button
                              type="button"
                              variant="ghost"
                              size="sm"
                              className="h-auto min-h-0 max-w-[260px] flex-col items-start gap-0 truncate p-0 text-left text-[13px] font-medium text-foreground"
                              onPress={() => void view(row)}
                            >
                              <span className="block max-w-[260px] truncate" title={row.entity_label ?? row.entity_id}>
                                {row.entity_label ?? row.entity_id}
                              </span>
                              <span className="block max-w-[260px] truncate font-mono text-xs font-normal leading-4 text-muted">
                                {row.entity_id}
                              </span>
                            </Button>
                          </Table.Cell>
                          <Table.Cell className="text-[13px] text-muted">
                            {t(TYPE_LABELS[row.entity_type] ?? row.entity_type)}
                            {row.restored_at ? (
                              <Chip size="sm" variant="soft" color="success" className="ml-1.5">
                                <Chip.Label className="px-0 text-xs">{t("restored")}</Chip.Label>
                              </Chip>
                            ) : null}
                          </Table.Cell>
                          <Table.Cell className="whitespace-nowrap text-xs text-muted">
                            <span title={row.deleted_at}>{when(row.deleted_at)}</span>
                          </Table.Cell>
                          <Table.Cell className="text-[13px] text-muted">{row.actor ?? "—"}</Table.Cell>
                          <Table.Cell className="whitespace-nowrap text-xs text-muted">
                            {row.restored_at ? "—" : when(purgeAt)}
                          </Table.Cell>
                          <Table.Cell className="whitespace-nowrap text-right">
                            <div className="flex items-center justify-end gap-1">
                              <Button
                                isIconOnly
                                size="sm"
                                variant="ghost"
                                className="size-7 min-w-7 rounded-lg text-muted data-[hover=true]:text-foreground"
                                aria-label={t("View snapshot for {name}", { name: row.entity_label ?? row.entity_id })}
                                onPress={() => void view(row)}
                              >
                                <Eye size={14} />
                              </Button>
                              {!row.restored_at ? (
                                <>
                                  <Button
                                    size="sm"
                                    variant="ghost"
                                    className="h-7 rounded-[10px] bg-accent-soft px-2.5 text-xs font-medium text-accent-soft-foreground"
                                    isDisabled={!canWrite}
                                    onPress={() => {
                                      setActionError(null);
                                      setRestoreTarget(row);
                                    }}
                                  >
                                    {t("Restore")}
                                  </Button>
                                  <span title={readOnlyHint} className="inline-flex">
                                    <Button
                                      size="sm"
                                      variant="ghost"
                                      className="h-7 rounded-[10px] bg-danger-soft px-2.5 text-xs font-medium text-danger"
                                      isDisabled={!canWrite}
                                      onPress={() => {
                                        setActionError(null);
                                        setPurgeTarget(row);
                                      }}
                                    >
                                      {t("Delete")}
                                    </Button>
                                  </span>
                                </>
                              ) : null}
                            </div>
                          </Table.Cell>
                        </Table.Row>
                      );
                    })}
                  </Table.Body>
                </Table.Content>
              </Table.ScrollContainer>
            </Table>
            <div className="flex flex-wrap items-center justify-between gap-2 border-t border-separator px-5 py-3.5">
              <span className="text-xs text-muted">
                {t("Showing {first}–{last} of {count} items", {
                  first: firstShown,
                  last: lastShown,
                  count: filtered.length,
                })}
              </span>
              <div className="flex items-center gap-1">
                <Button
                  size="sm"
                  variant="ghost"
                  className="h-8 rounded-lg px-2.5 text-xs text-muted data-[hover=true]:text-foreground"
                  isDisabled={currentPage === 0}
                  onPress={() => setPage(Math.max(0, currentPage - 1))}
                >
                  {t("Previous")}
                </Button>
                {pageNumbers.map((index) => (
                  <Button
                    key={index}
                    size="sm"
                    variant="ghost"
                    aria-label={t("Page {page}", { page: index + 1 })}
                    aria-current={currentPage === index ? "page" : undefined}
                    className={
                      currentPage === index
                        ? "size-7 min-w-7 rounded-lg bg-accent p-0 text-xs font-medium text-accent-foreground"
                        : "size-7 min-w-7 rounded-lg p-0 text-xs font-normal text-muted data-[hover=true]:bg-surface-secondary data-[hover=true]:text-foreground"
                    }
                    onPress={() => setPage(index)}
                  >
                    {index + 1}
                  </Button>
                ))}
                <Button
                  size="sm"
                  variant="ghost"
                  className="h-8 rounded-lg px-2.5 text-xs text-muted data-[hover=true]:text-foreground"
                  isDisabled={currentPage >= pageCount - 1}
                  onPress={() => setPage(Math.min(pageCount - 1, currentPage + 1))}
                >
                  {t("Next")}
                </Button>
              </div>
            </div>
          </>
        )}
      </Card>

      {viewRow ? (
        <Dialog
          title={t("Snapshot")}
          lede={`${t(TYPE_LABELS[viewRow.entity_type] ?? viewRow.entity_type)} · ${viewRow.entity_label ?? viewRow.entity_id} · ${t("deleted {when} by {actor}", { when: when(viewRow.deleted_at), actor: viewRow.actor ?? "—" })}`}
          onClose={() => setViewRow(null)}
          actions={
            <Button type="button" variant="secondary" onPress={() => setViewRow(null)}>
              {t("Close")}
            </Button>
          }
        >
          <pre className="max-h-[60vh] overflow-auto whitespace-pre-wrap break-words rounded-xl border border-separator bg-surface-secondary p-3 font-mono text-xs text-foreground">
            {viewPayload ?? "…"}
          </pre>
        </Dialog>
      ) : null}

      {emptyOpen ? (
        <ConfirmDialog
          title={t("Empty the trash?")}
          lede="Every non-restored snapshot is deleted for good. After this, nothing in the trash can be restored."
          confirmLabel={t("Empty trash")}
          requireText="empty"
          busy={busy}
          error={actionError}
          summary={t("{count} records will be purged permanently.", { count: activeTrash })}
          onConfirm={() => void emptyTrash()}
          onClose={() => {
            if (!busy) setEmptyOpen(false);
          }}
        />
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
    </div>
  );
}

function StatCard({
  label,
  value,
  sub,
}: {
  label: string;
  value: string;
  sub?: string;
  icon?: React.ReactNode;
  tone?: "accent" | "success" | "warning";
}) {
  return (
    <Card className="gap-1.5 rounded-2xl border border-separator bg-surface p-4 text-foreground shadow-surface">
      <span className="text-xs text-muted">{label}</span>
      <span className="text-[22px] font-medium leading-7  tabular-nums text-foreground">{value}</span>
      {sub ? <span className="text-xs leading-4 text-muted">{sub}</span> : null}
    </Card>
  );
}
