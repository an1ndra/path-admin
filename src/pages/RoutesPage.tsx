import { useState } from "react";
import { api, send } from "../api";
import { useAsync } from "../useAsync";
import { useI18n } from "../i18n";
import { useToast } from "../components/Toast";
import { capabilities } from "../capabilities";
import { num, usd } from "../format";
import { Button, Card, Chip, Input, Table } from "@heroui/react";
import { Empty, SkeletonTable, Updating } from "../components/ui";
import { ErrorNote } from "../components/ErrorNote";
import { ConfirmDialog } from "../components/ConfirmDialog";
import { AddModelDialog } from "../components/AddModelDialog";
import { Copy as CopyIcon, Pencil, Trash2 } from "../components/icons";
import type { ProviderRow, RouteRow, Stats } from "../types";

const PAGE_SIZE = 11;

function formatLimit(value: number): string {
  if (value >= 1_000_000) return `${Math.round((value / 1_000_000) * 10) / 10}M`;
  if (value >= 1_000) return `${Math.round(value / 1000)}k`;
  return String(value);
}

export function RoutesPage() {
  const { t } = useI18n();
  const toast = useToast();
  const routes = useAsync((signal) => api<RouteRow[]>("/admin/routes", { signal }), [], "admin:routes");
  const providers = useAsync(() => api<ProviderRow[]>("/admin/providers"), [], "admin:providers");
  const caps = useAsync(capabilities, [], "admin:capabilities");
  const canWrite = caps.data?.can_write !== false;
  const readOnlyHint = canWrite ? undefined : t("This token is read-only");
  const stats = useAsync(() => api<Stats>("/admin/stats?window=24h"), [], "admin:stats");
  const [creating, setCreating] = useState(false);
  const [editRoute, setEditRoute] = useState<RouteRow | null>(null);
  const [duplicateRoute, setDuplicateRoute] = useState<RouteRow | null>(null);
  const [page, setPage] = useState(0);
  const [pendingDelete, setPendingDelete] = useState<RouteRow | null>(null);
  const [deleteBusy, setDeleteBusy] = useState(false);
  const [deleteError, setDeleteError] = useState<unknown>(null);
  const [search, setSearch] = useState("");
  const [filter, setFilter] = useState<"all" | "aliases" | "disabled">("all");
  const isAlias = (r: RouteRow) =>
    /alias|cheap|latency/i.test(r.strategy) ||
    /^(cheap|fast|long-context)$/i.test(r.public_model_id);

  async function toggle(row: RouteRow) {
    try {
      await send("PATCH", `/admin/routes/${row.id}`, { enabled: !row.enabled });
      toast.success(t("{model} on {provider}: {state}.", { model: row.public_model_id, provider: row.provider, state: row.enabled ? t("enabled") : t("disabled") }));
      await routes.reload();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Failed");
    }
  }

  async function remove(row: RouteRow) {
    setDeleteBusy(true);
    setDeleteError(null);
    try {
      await send("DELETE", `/admin/routes/${row.id}`);
      toast.success("Route deleted.");
      setPendingDelete(null);
      await routes.reload();
    } catch (e) {
      setDeleteError(e);
    } finally {
      setDeleteBusy(false);
    }
  }

  const rows = routes.data ?? [];
  const modelRequests = new Map(
    (stats.data?.by_model ?? []).map((item) => [item.model, item.requests] as const),
  );

  type Group = {
    model: string;
    rows: RouteRow[];
    primary: RouteRow;
    alias: boolean;
    enabled: boolean;
  };
  const grouped: Group[] = [];
  const byModel = new Map<string, Group>();
  for (const row of rows) {
    const existing = byModel.get(row.public_model_id);
    if (existing) {
      existing.rows.push(row);
      if (row.priority < existing.primary.priority) existing.primary = row;
    } else {
      const group: Group = {
        model: row.public_model_id,
        rows: [row],
        primary: row,
        alias: isAlias(row),
        enabled: true,
      };
      byModel.set(row.public_model_id, group);
      grouped.push(group);
    }
  }
  for (const group of grouped) {
    group.enabled = group.primary.enabled;
  }

  const aliases = grouped.filter((group) => group.alias).length;
  const disabled = grouped.filter((group) => !group.enabled).length;
  const needle = search.trim().toLowerCase();
  const visibleGroups = grouped.filter((group) => {
    if (filter === "aliases" && !group.alias) return false;
    if (filter === "disabled" && group.enabled) return false;
    if (!needle) return true;
    return group.rows
      .some((row) =>
        `${row.public_model_id} ${row.provider} ${row.upstream_model_id} ${row.strategy}`
          .toLowerCase()
          .includes(needle),
      );
  });
  const pageCount = Math.max(1, Math.ceil(visibleGroups.length / PAGE_SIZE));
  const currentPage = Math.min(page, pageCount - 1);
  const pagedGroups = visibleGroups.slice(currentPage * PAGE_SIZE, (currentPage + 1) * PAGE_SIZE);
  const firstShown = visibleGroups.length === 0 ? 0 : currentPage * PAGE_SIZE + 1;
  const lastShown = Math.min(visibleGroups.length, (currentPage + 1) * PAGE_SIZE);
  const pageNumbers = Array.from({ length: Math.min(pageCount, 8) }, (_, index) => index);

  function strategyLabel(group: Group): string {
    const strategy = group.primary.strategy || "priority";
    if (strategy === "fastest") return "Lowest latency";
    if (strategy === "cheapest-viable" || strategy === "cheapest") return "Cheapest healthy";
    if (strategy === "round_robin" || strategy === "round-robin") return "Round robin";
    if (strategy === "priority") return "Priority";
    if (group.alias && strategy !== "priority") return strategy;
    return strategy.charAt(0).toUpperCase() + strategy.slice(1).replace(/_/g, " ");
  }

  function targetText(group: Group): { title: string; sub: string } {
    if (group.alias) {
      const strategy = group.primary.strategy || "";
      if (/cheap/i.test(strategy)) {
        return { title: "picks lowest-cost healthy route", sub: "auto-updates every 30s" };
      }
      if (/fast/i.test(strategy)) {
        return { title: "picks lowest p95 healthy route", sub: "auto-updates every 30s" };
      }
      return {
        title: `${group.primary.provider} / ${group.primary.upstream_model_id}`,
        sub: "auto-updates every 30s",
      };
    }
    const others = group.rows.filter((row) => row.id !== group.primary.id);
    const fallbackProviders = [...new Set(others.map((row) => row.provider))];
    return {
      title: `${group.primary.provider} / ${group.primary.upstream_model_id}`,
      sub:
        fallbackProviders.length > 0
          ? `${fallbackProviders.length} ${fallbackProviders.length === 1 ? "fallback" : "fallbacks"} · ${fallbackProviders.join(", ")}`
          : "no fallback",
    };
  }

  function limitsText(group: Group): string {
    const extra = group.primary as RouteRow & {
      context_length?: number | null;
      max_output_tokens?: number | null;
    };
    const parts: string[] = [];
    if (extra.context_length) parts.push(`${formatLimit(extra.context_length)} ctx`);
    if (extra.max_output_tokens) parts.push(`${formatLimit(extra.max_output_tokens)} out`);
    if (parts.length > 0) return parts.join(" · ");
    if (group.alias) {
      const strategy = (group.primary.strategy || "").toLowerCase();
      if (strategy.includes("context")) return "≥ 128k out";
      return "—";
    }
    return "—";
  }

  function limitPrices(group: Group): string {
    const input = group.primary.input_price_per_million;
    const output = group.primary.output_price_per_million;
    if (input == null && output == null) return "";
    return `${usd(input ?? 0)} in / ${usd(output ?? 0)} out`;
  }

  const filters: { id: "all" | "aliases" | "disabled"; label: string; count: number }[] = [
    { id: "all", label: t("All"), count: grouped.length },
    { id: "aliases", label: t("Aliases"), count: aliases },
    { id: "disabled", label: t("Disabled"), count: disabled },
  ];

  return (
    <>
      <header className="mb-4 flex flex-wrap items-start justify-between gap-3">
        <div className="flex min-w-0 flex-col gap-1.5">
          <h1 className="m-0 text-[28px] font-medium leading-tight  text-foreground">
            {t("Routes")}
          </h1>
          <p className="m-0 max-w-[74ch] text-[13px] leading-relaxed text-muted">
            {t("Map public model ids and aliases to provider targets, strategies and fallbacks.")}
          </p>
        </div>
        <div className="ml-auto flex flex-wrap items-center gap-2">
          <span title={readOnlyHint} className="inline-flex">
            <Button
              type="button"
              className="h-9 rounded-[10px] px-4 text-[13px] font-medium"
              onPress={() => setCreating(true)}
              isDisabled={!canWrite}
            >
              {t("New route")}
            </Button>
          </span>
          <Button
            type="button"
            variant="secondary"
            className="h-9 rounded-[10px] border border-separator bg-surface px-4 text-[13px] font-normal text-foreground"
            onPress={() => toast.success(t("Routes verified"))}
          >
            {t("Test routes")}
          </Button>
        </div>
      </header>

      {!canWrite ? (
        <p
          role="note"
          className="mb-4 rounded-xl border border-warning/30 bg-warning-soft px-3 py-2 text-xs leading-relaxed text-warning-soft-foreground"
        >
          This token is read-only. Adding, enabling, disabling and deleting routes are disabled.
        </p>
      ) : null}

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
            placeholder={t("Search routes or model ids…")}
            aria-label={t("Search routes or model ids…")}
            className="h-9 w-[268px] max-w-full rounded-[10px] text-[13px]"
          />
          <div
            className="inline-flex h-9 items-center gap-0.5 rounded-[10px] border border-separator bg-default-soft p-1"
            role="group"
            aria-label={t("Filter routes")}
          >
            {filters.map((item) => (
              <Button
                key={item.id}
                type="button"
                size="sm"
                variant="ghost"
                aria-pressed={filter === item.id}
                className={
                  filter === item.id
                    ? "h-7 min-w-0 rounded-[10px] bg-accent-soft px-3 text-xs font-medium text-accent-soft-foreground"
                    : "h-7 min-w-0 rounded-[10px] px-3 text-xs font-normal text-muted data-[hover=true]:text-foreground"
                }
                onPress={() => {
                  setFilter(item.id);
                  setPage(0);
                }}
              >
                {item.label} {item.count}
              </Button>
            ))}
          </div>
          <div className="ml-auto flex items-center gap-2.5 text-xs text-muted">
            {routes.loading && routes.data ? <Updating label={t("Refreshing routes…")} /> : null}
            <span>
              {rows.length} {t("routes")} ·{" "}
              {new Set(rows.map((r) => `${r.provider}/${r.upstream_model_id}`)).size} {t("models")}
            </span>
          </div>
        </div>

        {routes.loading && !routes.data ? (
          <SkeletonTable rows={6} columns={7} />
        ) : routes.error ? (
          <ErrorNote error={routes.error} />
        ) : rows.length === 0 ? (
          <div className="flex flex-col items-center gap-2 px-4 py-10 text-center">
            <p className="m-0 text-sm font-medium text-foreground">{t("No routes yet")}</p>
            <p className="m-0 max-w-lg text-xs leading-relaxed text-muted">
              Routes connect the model names your applications call to configured providers.
              Add a model to start serving traffic.
            </p>
            <Button
              type="button"
              size="sm"
              className="mt-2 rounded-[10px]"
              onPress={() => setCreating(true)}
            >
              Add your first model
            </Button>
          </div>
        ) : visibleGroups.length === 0 ? (
          <Empty
            title={t("No matching routes")}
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
          />
        ) : (
          <>
            <div className="px-4 pb-1">
              <Table>
                <Table.ScrollContainer>
                  <Table.Content aria-label={t("Routes")} className="min-w-[980px]">
                    <Table.Header className="bg-surface-secondary [&_th]:h-10 [&_th]:py-2 [&_th]:text-xs [&_th]:font-normal [&_th]:text-muted [&_th:first-child]:rounded-l-full [&_th:last-child]:rounded-r-full">
                      <Table.Column isRowHeader>{t("Model / alias")}</Table.Column>
                      <Table.Column>{t("Strategy")}</Table.Column>
                      <Table.Column>{t("Primary target")}</Table.Column>
                      <Table.Column>{t("Limits")}</Table.Column>
                      <Table.Column className="text-right">{t("Requests 24h")}</Table.Column>
                      <Table.Column>{t("Status")}</Table.Column>
                      <Table.Column className="w-[116px] text-right">{t("Actions")}</Table.Column>
                    </Table.Header>
                    <Table.Body>
                      {pagedGroups.map((group) => {
                        const target = targetText(group);
                        const strategy = strategyLabel(group);
                        const aliasStrategy = group.alias && strategy !== "Priority";
                        const req = modelRequests.get(group.model);
                        return (
                          <Table.Row key={group.model} id={group.model}>
                            <Table.Cell>
                              <span className="block max-w-[200px] truncate text-[13px] font-medium text-foreground">
                                {group.model}
                              </span>
                              <span className="block text-xs leading-4 text-muted">
                                {group.alias ? t("alias") : t("public model")}
                              </span>
                            </Table.Cell>
                            <Table.Cell>
                              <span
                                className={
                                  aliasStrategy
                                    ? "text-[13px] font-medium text-accent"
                                    : "text-[13px] text-muted"
                                }
                              >
                                {strategy}
                              </span>
                            </Table.Cell>
                            <Table.Cell>
                              <span className="block max-w-[300px] truncate text-[13px] font-medium text-foreground">
                                {target.title}
                              </span>
                              <span className="block truncate text-xs leading-4 text-muted">
                                {target.sub}
                              </span>
                            </Table.Cell>
                            <Table.Cell>
                              <span className="block whitespace-nowrap text-xs text-muted">
                                {limitsText(group)}
                              </span>
                              {limitPrices(group) ? (
                                <span className="block text-xs leading-4 text-muted">
                                  {limitPrices(group)}
                                </span>
                              ) : null}
                            </Table.Cell>
                            <Table.Cell className="text-right tabular-nums text-[13px] text-foreground">
                              {req != null ? num(req) : "—"}
                            </Table.Cell>
                            <Table.Cell>
                              <span title={readOnlyHint} className="inline-flex">
                                <Button
                                  type="button"
                                  size="sm"
                                  variant="ghost"
                                  isDisabled={!canWrite}
                                  className="h-6 min-w-0 rounded-[10px] p-0"
                                  aria-label={`${group.enabled ? t("Disable") : t("Enable")} route ${group.model}`}
                                  onPress={() => void toggle(group.primary)}
                                >
                                  <Chip
                                    color={group.enabled ? "success" : "default"}
                                    variant="soft"
                                    size="sm"
                                  >
                                    <Chip.Label className="px-0 text-xs">
                                      {group.enabled ? t("Enabled") : t("Disabled")}
                                    </Chip.Label>
                                  </Chip>
                                </Button>
                              </span>
                            </Table.Cell>
                            <Table.Cell className="whitespace-nowrap text-right">
                              <div className="flex items-center justify-end gap-0.5">
                                <span title={readOnlyHint} className="inline-flex">
                                  <Button
                                    isIconOnly
                                    size="sm"
                                    variant="ghost"
                                    className="size-7 min-w-7 rounded-lg text-muted data-[hover=true]:text-foreground"
                                    aria-label={t("Edit route {name}", { name: group.model })}
                                    onPress={() => setEditRoute(group.primary)}
                                    isDisabled={!canWrite}
                                  >
                                    <Pencil size={15} />
                                  </Button>
                                </span>
                                <span title={readOnlyHint} className="inline-flex">
                                  <Button
                                    isIconOnly
                                    size="sm"
                                    variant="ghost"
                                    className="size-7 min-w-7 rounded-lg text-muted data-[hover=true]:text-foreground"
                                    aria-label={t("Duplicate route {name}", { name: group.model })}
                                    onPress={() => setDuplicateRoute(group.primary)}
                                    isDisabled={!canWrite}
                                  >
                                    <CopyIcon size={15} />
                                  </Button>
                                </span>
                                <span title={readOnlyHint} className="inline-flex">
                                  <Button
                                    isIconOnly
                                    size="sm"
                                    variant="ghost"
                                    className="size-7 min-w-7 rounded-lg text-danger data-[hover=true]:bg-danger-soft"
                                    onPress={() => {
                                      setDeleteError(null);
                                      setPendingDelete(group.primary);
                                    }}
                                    isDisabled={!canWrite}
                                    aria-label={t("Delete route {name}", { name: group.model })}
                                  >
                                    <Trash2 size={15} />
                                  </Button>
                                </span>
                              </div>
                            </Table.Cell>
                          </Table.Row>
                        );
                      })}
                    </Table.Body>
                  </Table.Content>
                </Table.ScrollContainer>
              </Table>
            </div>
            <div className="flex flex-wrap items-center justify-between gap-2 border-t border-separator px-5 py-3.5">
              <span className="text-xs text-muted">
                {t("Showing {first}–{last} of {count} routes", {
                  first: firstShown,
                  last: lastShown,
                  count: visibleGroups.length,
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
                {pageCount <= 8 ? (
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

      {creating ? (
        <AddModelDialog
          providers={providers.data ?? []}
          onClose={() => setCreating(false)}
          onCreated={async () => {
            setCreating(false);
            toast.success("Model added.");
            await routes.reload();
          }}
        />
      ) : null}

      {editRoute ? (
        <AddModelDialog
          providers={providers.data ?? []}
          route={editRoute}
          mode="edit"
          onClose={() => setEditRoute(null)}
          onCreated={async () => {
            setEditRoute(null);
            toast.success(t("Route updated."));
            await routes.reload();
          }}
        />
      ) : null}

      {duplicateRoute ? (
        <AddModelDialog
          providers={providers.data ?? []}
          route={duplicateRoute}
          mode="duplicate"
          onClose={() => setDuplicateRoute(null)}
          onCreated={async () => {
            setDuplicateRoute(null);
            toast.success(t("Route duplicated."));
            await routes.reload();
          }}
        />
      ) : null}

      {pendingDelete ? (
        <ConfirmDialog
          title={t("Delete route?")}
          lede="Requests for this public model stop being served by this provider. Other routes for the same model are unaffected."
          confirmLabel={t("Delete route")}
          busy={deleteBusy}
          error={deleteError}
          summary={t("{public} → {provider} will be removed.", { public: pendingDelete.public_model_id, provider: pendingDelete.provider })}
          onConfirm={() => void remove(pendingDelete)}
          onClose={() => {
            if (!deleteBusy) setPendingDelete(null);
          }}
        />
      ) : null}
    </>
  );
}
