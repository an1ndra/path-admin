import { useState } from "react";
import { Link } from "@tanstack/react-router";
import { Button, Card, Checkbox, Chip, Input, Label, Table } from "@heroui/react";
import { api, send } from "../api";
import { useAsync } from "../useAsync";
import { useI18n } from "../i18n";
import { useToast } from "../components/Toast";
import { capabilities } from "../capabilities";
import { num, usd, when } from "../format";
import { downloadCsv, stampedName, toCsv } from "../lib/csv";
import { Empty, SkeletonTable, Updating } from "../components/ui";
import {
  BanKey,
  Pencil,
  Power,
} from "../components/icons";
import { ErrorNote } from "../components/ErrorNote";
import { Dialog, DialogSection } from "../components/Dialog";
import type { EndUserRow } from "../types";

const PAGE_SIZE = 8;

function compact(value: number): string {
  if (!Number.isFinite(value)) return "0";
  if (value >= 1_000_000) return `${Math.round((value / 1_000_000) * 10) / 10}M`;
  if (value >= 1000) return `${Math.round(value / 1000)}k`;
  return String(value);
}

/** End users are the caller's own customer ids, attributed through the end_user field. */
export function EndUsersPage() {
  const { t } = useI18n();
  const toast = useToast();
  const endUsers = useAsync(
    () => api<EndUserRow[]>("/admin/end-users?limit=200"),
    [],
    "admin:end-users",
  );
  const caps = useAsync(capabilities, [], "admin:capabilities");
  const canWrite = caps.data?.can_write !== false;
  const readOnlyHint = canWrite ? undefined : t("This token is read-only");
  const [target, setTarget] = useState<EndUserRow | null>(null);
  const [selected, setSelected] = useState<Set<string>>(() => new Set());
  const [bulkOpen, setBulkOpen] = useState(false);
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);
  const [search, setSearch] = useState("");
  const [filter, setFilter] = useState<"all" | "active" | "blocked">("all");
  const [page, setPage] = useState(0);
  const [detail, setDetail] = useState<EndUserRow | null>(null);

  const rows = endUsers.data ?? [];
  const activeCount = rows.filter((row) => !row.blocked).length;
  const blockedCount = rows.filter((row) => row.blocked).length;
  const totalSpend = rows.reduce((sum, row) => {
    const amount = typeof row.cost_usd === "number" ? row.cost_usd : Number(row.cost_usd);
    return sum + (Number.isFinite(amount) ? amount : 0);
  }, 0);
  const elapsedDays = Math.max(1, new Date().getDate());
  const avgDailySpend = totalSpend / elapsedDays;
  const hasData = endUsers.data !== null;

  const needle = search.trim().toLowerCase();
  const filteredRows = rows.filter((row) => {
    if (filter === "active" && row.blocked) return false;
    if (filter === "blocked" && !row.blocked) return false;
    if (!needle) return true;
    return row.end_user.toLowerCase().includes(needle);
  });
  const pageCount = Math.max(1, Math.ceil(filteredRows.length / PAGE_SIZE));
  const currentPage = Math.min(page, pageCount - 1);
  const pagedRows = filteredRows.slice(
    currentPage * PAGE_SIZE,
    (currentPage + 1) * PAGE_SIZE,
  );
  const firstShown = filteredRows.length === 0 ? 0 : currentPage * PAGE_SIZE + 1;
  const lastShown = Math.min(filteredRows.length, (currentPage + 1) * PAGE_SIZE);
  const pageNumbers = Array.from({ length: pageCount }, (_, index) => index);

  function toggleOne(id: string) {
    setSelected((current) => {
      const next = new Set(current);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }

  const blockable = rows.filter((row) => !row.blocked);
  const allSelected = blockable.length > 0 && blockable.every((row) => selected.has(row.end_user));
  function toggleAll() {
    setSelected((current) => {
      const next = new Set(current);
      if (allSelected) blockable.forEach((row) => next.delete(row.end_user));
      else blockable.forEach((row) => next.add(row.end_user));
      return next;
    });
  }

  function exportCsv() {
    const csv = toCsv<EndUserRow>(
      [
        { key: "end_user", header: t("End user"), value: (row) => row.end_user },
        { key: "requests", header: t("Requests"), value: (row) => row.requests },
        { key: "tokens", header: t("Tokens"), value: (row) => row.total_tokens },
        { key: "spend", header: t("Spend"), value: (row) => row.cost_usd },
        { key: "last_seen", header: t("Last seen"), value: (row) => row.last_seen ?? "" },
        {
          key: "state",
          header: t("State"),
          value: (row) => (row.blocked ? "blocked" : "active"),
        },
      ],
      rows,
    );
    downloadCsv(stampedName("end-users"), csv);
  }

  function openBlockSelected() {
    if (selected.size === 0) {
      toast.info(t("Select one or more active end users to block."));
      return;
    }
    setReason("");
    setBulkOpen(true);
  }

  async function block() {
    const ids = target ? [target.end_user] : [...selected];
    if (ids.length === 0) return;
    setBusy(true);

    let failed = 0;
    try {
      for (const id of ids) {
        try {
          await send("POST", "/admin/end-users/block", {
            end_user: id,
            reason: reason.trim() || null,
          });
        } catch {
          failed += 1;
        }
      }
      toast.success(
        failed === 0
          ? `${ids.length === 1 ? ids[0] : `${ids.length} end users`} blocked. Their requests now fail with end_user_blocked.`
          : t("Blocked {done} of {total}; {failed} failed.", { done: ids.length - failed, total: ids.length, failed }),
      );
      setTarget(null);
      setBulkOpen(false);
      setSelected(new Set());
      setReason("");
      await endUsers.reload();
    } finally {
      setBusy(false);
    }
  }

  async function unblock(row: EndUserRow) {
    try {
      await send("DELETE", `/admin/end-users/block?endUser=${encodeURIComponent(row.end_user)}`);
      toast.success(t("{name} unblocked.", { name: row.end_user }));
      await endUsers.reload();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : t("Could not unblock the end user."));
    }
  }

  return (
    <>
      <header className="mb-4 flex flex-wrap items-start justify-between gap-3">
        <div className="flex min-w-0 flex-col gap-1.5">
          <h1 className="m-0 text-[28px] font-medium leading-tight  text-foreground">
            {t("End users")}
          </h1>
          <p className="m-0 max-w-[74ch] text-[13px] leading-relaxed text-muted">
            {t("The caller's own customer ids, aggregated from usage. Blocking one refuses every request carrying that")}{" "}
            <code className="rounded bg-surface-secondary px-1 font-mono text-xs text-foreground">end_user</code>
            {t(", whichever key sends it.")}
          </p>
        </div>
        <div className="ml-auto flex flex-wrap items-center gap-2">
          <Button
            type="button"
            variant="secondary"
            className="h-9 rounded-[10px] border border-separator bg-surface px-4 text-[13px] font-normal text-foreground"
            onPress={exportCsv}
            isDisabled={rows.length === 0}
          >
            {t("Export CSV")}
          </Button>
          <span className="inline-flex" title={readOnlyHint}>
            <Button
              type="button"
              className="h-9 rounded-[10px] px-4 text-[13px] font-medium"
              onPress={openBlockSelected}
              isDisabled={!canWrite}
            >
              {t("Block user")}
            </Button>
          </span>
        </div>
      </header>

      <div className="mb-5 grid grid-cols-1 gap-3.5 sm:grid-cols-2 xl:grid-cols-4">
        <Card className="gap-1.5 rounded-2xl border border-separator bg-surface p-4 shadow-surface">
          <span className="text-xs text-muted">
            {t("Active end users")}
          </span>
          <span className="text-[22px] font-medium leading-7  text-foreground">
            {hasData ? num(activeCount) : "—"}
          </span>
          {hasData ? (
            <span className="text-xs leading-4 text-muted">
              {t("{count} attributed", { count: rows.length })}
            </span>
          ) : null}
        </Card>
        <Card className="gap-1.5 rounded-2xl border border-separator bg-surface p-4 shadow-surface">
          <span className="text-xs text-muted">
            {t("Blocked")}
          </span>
          <span className="text-[22px] font-medium leading-7  text-foreground">
            {hasData ? num(blockedCount) : "—"}
          </span>
          {hasData ? (
            <span className="text-xs leading-4 text-muted">
              {t("refused with end_user_blocked")}
            </span>
          ) : null}
        </Card>
        <Card className="gap-1.5 rounded-2xl border border-separator bg-surface p-4 shadow-surface">
          <span className="text-xs text-muted">
            {t("Spend this month")}
          </span>
          <span className="text-[22px] font-medium leading-7  text-foreground">
            {hasData ? usd(totalSpend) : "—"}
          </span>
          {hasData ? (
            <span className="text-xs leading-4 text-muted">
              {t("across {count} shown", { count: rows.length })}
            </span>
          ) : null}
        </Card>
        <Card className="gap-1.5 rounded-2xl border border-separator bg-surface p-4 shadow-surface">
          <span className="text-xs text-muted">
            {t("Avg daily spend")}
          </span>
          <span className="text-[22px] font-medium leading-7  text-foreground">
            {hasData ? usd(avgDailySpend) : "—"}
          </span>
          {hasData ? (
            <span className="text-xs leading-4 text-muted">{t("month to date")}</span>
          ) : null}
        </Card>
      </div>

      {!canWrite ? (
        <p
          className="mb-4 rounded-xl border border-separator bg-surface px-4 py-3 text-sm text-muted"
          role="note"
        >
          This token is read-only. Blocking and unblocking are disabled.
        </p>
      ) : null}

      {selected.size > 0 ? (
        <div
          className="mb-4 flex flex-wrap items-center gap-3 rounded-xl border border-separator bg-accent-soft px-4 py-2.5 text-sm text-accent-soft-foreground"
          role="status"
        >
          <span className="font-medium">{selected.size} selected</span>
          <Button type="button" size="sm" variant="ghost" onPress={() => setSelected(new Set())}>
            Clear selection
          </Button>
          <span className="flex-1" />
          {canWrite ? (
            <Button
              type="button"
              size="sm"
              variant="danger"
              onPress={() => {
                setReason("");
                setBulkOpen(true);
              }}
            >
              {t("Block selected")}
            </Button>
          ) : null}
        </div>
      ) : null}

      <Card
        aria-label={t("Attributed end users")}
        className="mb-[18px] gap-0 overflow-hidden rounded-2xl border border-separator bg-surface p-0 text-foreground shadow-surface"
      >
        <div className="flex flex-wrap items-center gap-2.5 px-5 pb-3.5 pt-5">
          <Input
            type="search"
            variant="secondary"
            value={search}
            onChange={(e) => {
              setSearch(e.target.value);
              setPage(0);
            }}
            placeholder={t("Search end users")}
            aria-label={t("Search end users")}
            className="h-9 w-[268px] max-w-full rounded-xl text-[13px]"
          />
          <div
            className="inline-flex h-9 items-center gap-0.5 rounded-xl bg-default-soft p-1"
            role="group"
            aria-label={t("Filter end users")}
          >
            {(
              [
                ["all", `${t("All")} ${rows.length}`],
                ["active", `${t("Active")} ${activeCount}`],
                ["blocked", `${t("Blocked")} ${blockedCount}`],
              ] as const
            ).map(([id, label]) => (
              <Button
                key={id}
                type="button"
                size="sm"
                variant="ghost"
                aria-pressed={filter === id}
                className={
                  filter === id
                    ? "h-7 min-w-0 rounded-lg bg-accent-soft px-3 text-xs font-medium text-accent-soft-foreground"
                    : "h-7 min-w-0 rounded-lg px-3 text-xs font-normal text-muted data-[hover=true]:bg-surface-secondary data-[hover=true]:text-foreground"
                }
                onPress={() => {
                  setFilter(id);
                  setPage(0);
                }}
              >
                {label}
              </Button>
            ))}
          </div>
          <div className="ml-auto flex items-center gap-2.5 text-xs text-muted">
            {endUsers.loading && endUsers.data ? (
              <Updating label={t("Refreshing end users…")} />
            ) : null}
            <span>
              {rows.length} {t("end users")} · {t("newest spend first")}
            </span>
          </div>
        </div>

        {endUsers.loading && !endUsers.data ? (
          <SkeletonTable rows={6} columns={8} />
        ) : endUsers.error ? (
          <ErrorNote error={endUsers.error} />
        ) : rows.length === 0 ? (
          <Empty title={t("No end users yet")}>
            {t("Send a request with")} <code>end_user</code> {t("(or the OpenAI")} <code>user</code>{" "}
            {t("field) to attribute spend. The id is stored on the usage row.")}
          </Empty>
        ) : filteredRows.length === 0 ? (
          <Empty
            title={t("No matching end users")}
            action={
              <Button
                type="button"
                variant="ghost"
                onPress={() => {
                  setSearch("");
                  setFilter("all");
                  setPage(0);
                }}
              >
                {t("Clear filters")}
              </Button>
            }
          >
            {t("Try a different end-user id or clear the filters.")}
          </Empty>
        ) : (
          <>
            <div className="px-4 pb-1">
              <Table>
                <Table.ScrollContainer>
                  <Table.Content aria-label={t("Attributed end users")} className="min-w-[900px]">
                    <Table.Header className="bg-surface-secondary [&_th]:h-10 [&_th]:py-2 [&_th]:text-xs [&_th]:font-normal [&_th]:text-muted [&_th:first-child]:rounded-l-full [&_th:last-child]:rounded-r-full">
                      <Table.Column id="select" className="w-9 pe-0">
                        <Checkbox
                          slot="selection"
                          aria-label={t("Select all unblocked end users")}
                          isSelected={allSelected}
                          isDisabled={blockable.length === 0}
                          onChange={toggleAll}
                          variant="secondary"
                        >
                          <Checkbox.Content>
                            <Checkbox.Control>
                              <Checkbox.Indicator />
                            </Checkbox.Control>
                          </Checkbox.Content>
                        </Checkbox>
                      </Table.Column>
                      <Table.Column isRowHeader id="end_user">
                        {t("End user")}
                      </Table.Column>
                      <Table.Column id="requests">{t("Requests")}</Table.Column>
                      <Table.Column id="tokens">{t("Tokens")}</Table.Column>
                      <Table.Column id="spend">{t("Spend")}</Table.Column>
                      <Table.Column id="daily">{t("Daily limit")}</Table.Column>
                      <Table.Column id="state">{t("State")}</Table.Column>
                      <Table.Column id="actions" className="w-[92px] text-right">
                        {t("Actions")}
                      </Table.Column>
                    </Table.Header>
                    <Table.Body>
                      {pagedRows.map((row) => (
                        <Table.Row
                          key={row.end_user}
                          id={row.end_user}
                          className={selected.has(row.end_user) ? "bg-accent-soft/40" : undefined}
                        >
                          <Table.Cell className="pe-0">
                            <Checkbox
                              slot="selection"
                              aria-label={t("Select {name}", { name: row.end_user })}
                              isSelected={selected.has(row.end_user)}
                              isDisabled={row.blocked}
                              onChange={() => toggleOne(row.end_user)}
                              variant="secondary"
                            >
                              <Checkbox.Content>
                                <Checkbox.Control>
                                  <Checkbox.Indicator />
                                </Checkbox.Control>
                              </Checkbox.Content>
                            </Checkbox>
                          </Table.Cell>
                          <Table.Cell>
                            <Link
                              to="/usage"
                              search={{ endUser: row.end_user }}
                              className="block max-w-[220px] truncate font-mono text-[13px] font-medium text-foreground hover:text-accent"
                            >
                              {row.end_user}
                            </Link>
                            <span className="block text-xs leading-4 text-muted">
                              {t("Last seen")} {when(row.last_seen)}
                            </span>
                          </Table.Cell>
                          <Table.Cell className="tabular-nums text-[13px] text-foreground">
                            {num(row.requests)}
                          </Table.Cell>
                          <Table.Cell className="tabular-nums text-[13px] text-foreground">
                            {compact(row.total_tokens)}
                          </Table.Cell>
                          <Table.Cell className="tabular-nums text-[13px] text-foreground">
                            {usd(row.cost_usd)}
                          </Table.Cell>
                          <Table.Cell>
                            {(() => {
                              const limits = row as EndUserRow & {
                                daily_limit_usd?: number | string | null;
                                daily_used_usd?: number | string | null;
                              };
                              const cap = Number(limits.daily_limit_usd);
                              const used = Number(limits.daily_used_usd ?? 0);
                              if (!Number.isFinite(cap) || cap <= 0) {
                                return (
                                  <div className="text-[13px] leading-5">
                                    <div className="text-foreground">{t("unlimited")}</div>
                                    <div className="text-xs text-muted">{t("no daily cap")}</div>
                                  </div>
                                );
                              }
                              const ratio = Math.min(1, Math.max(0, used / cap));
                              return (
                                <div className="w-[132px]">
                                  <div className="text-xs tabular-nums">
                                    <span className={ratio >= 1 ? "text-danger" : "text-foreground"}>{usd(used)}</span>
                                    <span className="text-muted"> / {usd(cap)}</span>
                                  </div>
                                  <span className="mt-1 block h-1.5 overflow-hidden rounded-full bg-default-soft">
                                    <span
                                      className={`block h-full rounded-full ${ratio >= 1 ? "bg-danger" : "bg-accent"}`}
                                      style={{ width: `${ratio * 100}%` }}
                                    />
                                  </span>
                                </div>
                              );
                            })()}
                          </Table.Cell>
                          <Table.Cell>
                            <Chip
                              color={row.blocked ? "danger" : "success"}
                              size="sm"
                              variant="soft"
                            >
                              <Chip.Label className="px-0 text-xs">
                                {row.blocked ? t("Blocked") : t("Active")}
                              </Chip.Label>
                            </Chip>
                          </Table.Cell>
                          <Table.Cell className="whitespace-nowrap text-right">
                            <div className="flex items-center justify-end gap-0.5">
                              <span title={t("View details")}>
                                <Button
                                  isIconOnly
                                  size="sm"
                                  variant="ghost"
                                  className="size-7 min-w-7 rounded-lg text-muted data-[hover=true]:text-foreground"
                                  aria-label={t("View details for {name}", { name: row.end_user })}
                                  onPress={() => setDetail(row)}
                                >
                                  <Pencil size={15} />
                                </Button>
                              </span>
                              {row.blocked ? (
                                <span className="inline-flex" title={readOnlyHint}>
                                  <Button
                                    isIconOnly
                                    size="sm"
                                    variant="ghost"
                                    className="size-7 min-w-7 rounded-lg text-muted data-[hover=true]:text-foreground"
                                    aria-label={t("Unblock {name}", { name: row.end_user })}
                                    onPress={() => void unblock(row)}
                                    isDisabled={!canWrite}
                                  >
                                    <Power size={15} />
                                  </Button>
                                </span>
                              ) : (
                                <span className="inline-flex" title={readOnlyHint}>
                                  <Button
                                    isIconOnly
                                    size="sm"
                                    variant="ghost"
                                    className="size-7 min-w-7 rounded-lg text-danger data-[hover=true]:bg-danger-soft"
                                    aria-label={t("Block {name}", { name: row.end_user })}
                                    onPress={() => {
                                      setReason("");
                                      setTarget(row);
                                    }}
                                    isDisabled={!canWrite}
                                  >
                                    <BanKey size={15} />
                                  </Button>
                                </span>
                              )}
                            </div>
                          </Table.Cell>
                        </Table.Row>
                      ))}
                    </Table.Body>
                  </Table.Content>
                </Table.ScrollContainer>
              </Table>
            </div>
            <div className="flex flex-wrap items-center justify-between gap-2 border-t border-separator px-5 py-3.5">
              <span className="text-xs text-muted">
                {t("Showing {first}–{last} of {count} end users", {
                  first: firstShown,
                  last: lastShown,
                  count: filteredRows.length,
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
                {pageNumbers.length <= 8 ? (
                  pageNumbers.map((index) => (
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
                  ))
                ) : (
                  <span className="px-2 text-xs tabular-nums text-muted">
                    {currentPage + 1} / {pageCount}
                  </span>
                )}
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

      {detail ? (
        <Dialog
          title={t("End user details")}
          lede={detail.end_user}
          onClose={() => setDetail(null)}
          summary={detail.end_user}
          actions={
            <Button type="button" variant="secondary" onPress={() => setDetail(null)}>
              {t("Close")}
            </Button>
          }
        >
          <dl className="grid grid-cols-[140px_1fr] gap-x-3 gap-y-2 text-sm">
            <dt className="text-muted">{t("Requests")}</dt>
            <dd className="m-0 tabular-nums text-foreground">{num(detail.requests)}</dd>
            <dt className="text-muted">{t("Tokens")}</dt>
            <dd className="m-0 tabular-nums text-foreground">{num(detail.total_tokens)}</dd>
            <dt className="text-muted">{t("Spend")}</dt>
            <dd className="m-0 tabular-nums text-foreground">{usd(detail.cost_usd)}</dd>
            <dt className="text-muted">{t("Last seen")}</dt>
            <dd className="m-0 text-foreground">{when(detail.last_seen)}</dd>
            <dt className="text-muted">{t("State")}</dt>
            <dd className="m-0">
              <Chip color={detail.blocked ? "danger" : "success"} size="sm" variant="soft">
                <Chip.Label className="px-0 text-xs">
                  {detail.blocked ? t("Blocked") : t("Active")}
                </Chip.Label>
              </Chip>
            </dd>
          </dl>
          <div className="mt-4">
            <Link
              to="/usage"
              search={{ endUser: detail.end_user }}
              className="text-[13px] font-medium text-accent hover:underline"
            >
              {t("View usage for {name}", { name: detail.end_user })}
            </Link>
          </div>
        </Dialog>
      ) : null}

      {target || bulkOpen ? (
        <Dialog
          title={bulkOpen ? `Block ${selected.size} end users` : t("Block end user")}
          lede={
            bulkOpen
              ? "Requests carrying any of the selected end_user ids will be refused before reaching a provider. Usage already stored is kept."
              : t('Requests carrying end_user "{name}" will be refused before reaching a provider. Usage already stored is kept.', { name: target?.end_user ?? "" })
          }
          onClose={() => {
            setTarget(null);
            setBulkOpen(false);
          }}
          onSubmit={(event) => {
            event.preventDefault();
            void block();
          }}
          summary={
            bulkOpen
              ? `${t("Block {count} end users", { count: selected.size })}${reason.trim() ? ` · ${reason.trim()}` : ""}`
              : reason.trim()
                ? `${t("Block {name}", { name: target?.end_user ?? "" })} · ${reason.trim()}`
                : t("Block {name}", { name: target?.end_user ?? "" })
          }
          error={null}
          actions={
            <>
              <Button
                type="button"
                variant="secondary"
                onPress={() => {
                  setTarget(null);
                  setBulkOpen(false);
                }}
              >
                Cancel
              </Button>
              <Button type="submit" variant="primary" isDisabled={busy}>
                {busy ? "Blocking…" : bulkOpen ? `Block ${selected.size}` : t("Block end user")}
              </Button>
            </>
          }
        >
          <DialogSection label={t("Reason")} note="optional; recorded in the audit log">
            <div className="flex flex-col gap-1.5">
              <Label htmlFor="block-reason" className="text-sm font-medium text-foreground">
                {t("Reason")}
              </Label>
              <Input
                id="block-reason"
                variant="secondary"
                value={reason}
                placeholder="abuse report, unpaid invoice"
                onChange={(e) => setReason(e.target.value)}
                spellCheck={false}
              />
              <p className="text-xs text-muted">{t("Shown in the audit entry, not to the blocked caller.")}</p>
            </div>
          </DialogSection>
        </Dialog>
      ) : null}
    </>
  );
}
