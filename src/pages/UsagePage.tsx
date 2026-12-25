import { useEffect, useState } from "react";
import { useNavigate, useSearch } from "@tanstack/react-router";
import { api, download } from "../api";
import { useAsync } from "../useAsync";
import { useDebounced } from "../hooks";
import { useI18n } from "../i18n";
import { useToast } from "../components/Toast";
import { ms, num, usd, when } from "../format";
import { Empty, SkeletonTable, Updating } from "../components/ui";
import {
  Button,
  Card,
  Chip,
  Input,
  Label,
  ListBox,
  Select,
  Table,
} from "@heroui/react";
import { ErrorNote } from "../components/ErrorNote";
import type { KeyRow, UsagePage as UsagePageData, UsageRow as UsageRowData } from "../types";
import type { UsageSearch } from "../lib/search";

const RANGES = [
  { id: "1h", label: "Last hour" },
  { id: "24h", label: "Last 24 hours" },
  { id: "48h", label: "Last 48 hours" },
  { id: "3d", label: "Last 3 days" },
  { id: "7d", label: "Last 7 days" },
  { id: "30d", label: "Last 30 days" },
];

/**
 * The full usage browser. The dashboard shows a slice; this page pages through the
 * stored rows and exports exactly the filtered set as CSV.
 *
 * Filters live in the URL, so "failed calls for key 7" is a link someone can paste
 * into a ticket, and the browser's back button undoes a filter change.
 */
export function UsagePage() {
  const { t } = useI18n();
  const toast = useToast();
  const navigate = useNavigate();
  const search = useSearch({ strict: false }) as UsageSearch;

  const range = search.window ?? "24h";
  const keyId = search.keyId ?? "";
  const endUser = search.endUser ?? "";
  const page = search.page ?? 0;
  const limit = 50;

  // The text box is local and debounced; the URL is written once the typing settles.
  const [endUserDraft, setEndUserDraft] = useState(endUser);
  const [searchText, setSearchText] = useState("");
  const debouncedEndUser = useDebounced(endUserDraft, 350);
  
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

  const params = new URLSearchParams({ window: range, limit: String(limit), page: String(page) });
  if (keyId) params.set("keyId", keyId);
  if (endUser.trim()) params.set("endUser", endUser.trim());
  const queryString = params.toString();
  const usage = useAsync(
    (signal) => api<UsagePageData>(`/admin/usage?${queryString}`, { signal }),
    [queryString],
    `admin:usage:${queryString}`,
  );

  async function exportCsv() {
    
    const exportParams = new URLSearchParams({ window: range });
    if (keyId) exportParams.set("keyId", keyId);
    if (endUser.trim()) exportParams.set("endUser", endUser.trim());
    try {
      await download(`/admin/usage/export?${exportParams.toString()}`);
    } catch (e) {
      toast.error(e instanceof Error ? e.message : t("Export failed"));
    }
  }

  const data = usage.data;
  const loadedRows = data?.data ?? [];
  const needle = searchText.trim().toLowerCase();
  const rows = needle
    ? loadedRows.filter((row) => {
        const haystack = [
          row.model,
          row.provider,
          row.key_name,
          row.key_id != null ? String(row.key_id) : "",
          row.status,
          row.error_code,
          row.end_user,
          row.request_id,
        ]
          .filter(Boolean)
          .join(" ")
          .toLowerCase();
        return haystack.includes(needle);
      })
    : loadedRows;
  // Older gateways do not return paging metadata; keep the page readable but do not
  // pretend Next works when the server ignores `page`.
  const paged = data != null && typeof data.total === "number";
  const total = paged ? (data?.total ?? loadedRows.length) : loadedRows.length;
  const hasMore = paged ? (data?.has_more ?? false) : false;
  const filtered = Boolean(keyId || endUser.trim() || range !== "24h" || searchText.trim());

  const spend = rows.reduce((sum, row) => {
    const value = Number(row.cost_usd ?? 0);
    return sum + (Number.isFinite(value) ? value : 0);
  }, 0);
  const tokens = rows.reduce((sum, row) => {
    const value = Number(row.total_tokens ?? 0);
    return sum + (Number.isFinite(value) ? value : 0);
  }, 0);
  const latencySamples = rows
    .map((row) => Number(row.latency_ms))
    .filter((value) => Number.isFinite(value) && value >= 0);
  const avgLatency =
    latencySamples.length > 0
      ? latencySamples.reduce((sum, value) => sum + value, 0) / latencySamples.length
      : 0;
  const sortedLatency = [...latencySamples].sort((a, b) => a - b);
  const p95Latency =
    sortedLatency.length > 0
      ? sortedLatency[Math.min(sortedLatency.length - 1, Math.floor(sortedLatency.length * 0.95))]
      : 0;
  const promptTokens = rows.reduce((sum, row) => sum + Number(row.prompt_tokens ?? 0), 0);
  const completionTokens = rows.reduce((sum, row) => sum + Number(row.completion_tokens ?? 0), 0);
  const tokenParts = promptTokens + completionTokens;
  const promptShare = tokenParts > 0 ? Math.round((promptTokens / tokenParts) * 100) : null;
  const completionShare = promptShare !== null ? 100 - promptShare : null;
  const statSub = needle ? t("matching search") : t("on this page");
  const requestCount = needle ? rows.length : total;
  const displayed = rows;

  const currentPageNumber = paged ? (data?.page ?? page) : 0;
  const pageCount = paged ? Math.max(1, Math.ceil(total / limit)) : 1;
  const firstShown = displayed.length === 0 ? 0 : currentPageNumber * limit + 1;
  const lastShown = Math.min(total, currentPageNumber * limit + displayed.length);
  const pageNumbers = Array.from({ length: Math.min(pageCount, 7) }, (_, index) => index);
  const rangeLabel = RANGES.find((r) => r.id === range)?.label ?? range;
  const statusLabel = (row: UsageRowData): string => {
    if (row.status === "error") {
      const code = (row.error_code ?? "").toLowerCase();
      if (code.includes("rate") || code.includes("limit")) return "429";
      if (code.includes("timeout")) return "timeout";
      if (code.includes("unavailable") || code.includes("overload")) return "503";
      if (code) return row.error_code ?? "error";
      return "500";
    }
    return /^\d+$/.test(row.status) ? row.status : "200";
  };

  return (
    <>
      <header className="mb-4 flex flex-wrap items-start justify-between gap-3">
        <div className="flex min-w-0 flex-col gap-1.5">
          <h1 className="m-0 text-[28px] font-medium leading-tight  text-foreground">
            {t("Usage")}
          </h1>
          <p className="m-0 max-w-[74ch] text-[13px] leading-relaxed text-muted">
            {t("Browse every stored request, filter by key or end user, and export the filtered rows as CSV.")}
          </p>
        </div>
        <div className="ml-auto flex flex-wrap items-center gap-2">
          {filtered ? (
            <Button
              type="button"
              variant="ghost"
              size="sm"
              className="h-9 rounded-[10px] px-3 text-[13px] text-muted"
              onPress={() => {
                setSearchText("");
                navigate({ href: "/usage" });
              }}
            >
              {t("Clear filters")}
            </Button>
          ) : null}
          <Button
            type="button"
            variant="secondary"
            className="h-9 rounded-[10px] border border-separator bg-surface px-4 text-[13px] font-normal text-foreground"
            onPress={exportCsv}
            isDisabled={!total}
          >
            {t("Export CSV")}
          </Button>
        </div>
      </header>

      <form
        className="mb-5 flex flex-wrap items-center gap-2 rounded-2xl border border-separator bg-surface p-3"
        onSubmit={(event) => {
          event.preventDefault();
          update({ window: range, keyId, endUser: endUserDraft.trim(), page: 0 });
        }}
      >
        <Input
          type="search"
          variant="secondary"
          aria-label={t("Search request id or model")}
          className="h-10 min-w-[220px] flex-1 rounded-xl text-[13px]"
          value={searchText}
          placeholder={t("Search request id or model")}
          onChange={(e) => setSearchText(e.target.value)}
        />
        <Select
          className="w-[152px]"
          variant="secondary"
          value={range}
          aria-label={t("Window")}
          onChange={(value) => {
            if (typeof value === "string" && value) update({ window: value, page: 0 });
          }}
        >
          <Label className="sr-only">{t("Window")}</Label>
          <Select.Trigger className="h-10 rounded-xl text-[13px]">
            <Select.Value />
            <Select.Indicator />
          </Select.Trigger>
          <Select.Popover>
            <ListBox>
              {RANGES.map((r) => (
                <ListBox.Item key={r.id} id={r.id} textValue={t(r.label)}>
                  {t(r.label)}
                  <ListBox.ItemIndicator />
                </ListBox.Item>
              ))}
            </ListBox>
          </Select.Popover>
        </Select>
        <Select
          className="w-[150px]"
          variant="secondary"
          value={keyId || "__all__"}
          aria-label={t("Client key")}
          onChange={(value) => {
            if (typeof value !== "string") return;
            update({ keyId: value === "__all__" ? "" : value, page: 0 });
          }}
        >
          <Label className="sr-only">{t("Client key")}</Label>
          <Select.Trigger className="h-10 rounded-xl text-[13px]">
            <Select.Value />
            <Select.Indicator />
          </Select.Trigger>
          <Select.Popover>
            <ListBox>
              <ListBox.Item id="__all__" textValue={t("All keys")}>
                {t("All keys")}
                <ListBox.ItemIndicator />
              </ListBox.Item>
              {(keys.data ?? []).map((k) => (
                <ListBox.Item key={k.id} id={String(k.id)} textValue={k.name}>
                  {k.name}
                  <ListBox.ItemIndicator />
                </ListBox.Item>
              ))}
            </ListBox>
          </Select.Popover>
        </Select>
        <Input
          type="search"
          variant="secondary"
          aria-label={t("End user")}
          className="h-10 w-[178px] rounded-xl text-[13px]"
          value={endUserDraft}
          placeholder={t("All end users")}
          onChange={(e) => setEndUserDraft(e.target.value)}
        />
        <div className="ml-auto flex items-center gap-2.5">
          <span className="whitespace-nowrap text-xs text-muted">
            {num(total)} {t("requests")}
          </span>
          <Button type="submit" className="h-10 rounded-xl px-4 text-[13px]">
            {t("Apply filters")}
          </Button>
        </div>
      </form>

      <div className="mb-5 grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <Card className="gap-1.5 rounded-2xl border border-separator bg-surface p-4 shadow-surface">
          <span className="text-xs   text-muted">{t("Requests")}</span>
          <span className="text-[22px] font-medium leading-7  text-foreground">
            {num(requestCount)}
          </span>
          <span className="text-xs leading-4 text-muted">
            {needle ? statSub : t("{count} in {window}", { count: num(total), window: t(rangeLabel) })}
          </span>
        </Card>
        <Card className="gap-1.5 rounded-2xl border border-separator bg-surface p-4 shadow-surface">
          <span className="text-xs   text-muted">{t("Spend")}</span>
          <span className="text-[22px] font-medium leading-7  text-foreground">
            {usd(spend)}
          </span>
          <span className="text-xs leading-4 text-muted">{needle ? statSub : t("on this page")}</span>
        </Card>
        <Card className="gap-1.5 rounded-2xl border border-separator bg-surface p-4 shadow-surface">
          <span className="text-xs   text-muted">{t("Tokens")}</span>
          <span className="text-[22px] font-medium leading-7  text-foreground">
            {num(tokens)}
          </span>
          <span className="text-xs leading-4 text-muted">
            {promptShare !== null
              ? `${promptShare}% ${t("prompt")} · ${completionShare}% ${t("completion")}`
              : statSub}
          </span>
        </Card>
        <Card className="gap-1.5 rounded-2xl border border-separator bg-surface p-4 shadow-surface">
          <span className="text-xs   text-muted">{t("Avg latency")}</span>
          <span className="text-[22px] font-medium leading-7  text-foreground">
            {ms(avgLatency)}
          </span>
          <span className="text-xs leading-4 text-muted">
            {latencySamples.length > 0
              ? `p95 ${ms(p95Latency)} · ${t("streaming excluded")}`
              : statSub}
          </span>
        </Card>
      </div>

      <Card className="gap-0 overflow-hidden rounded-2xl border border-separator bg-surface p-0 text-foreground shadow-surface">
        <header className="flex flex-wrap items-start justify-between gap-3 px-5 pb-4 pt-5">
          <div className="flex items-center gap-2.5">
            <h2 className="m-0 text-[15px] font-medium leading-5  text-foreground">
              {t("Recent requests")}
            </h2>
            <Chip color="success" variant="soft" size="sm">
              <Chip.Label className="px-0 text-xs">{t("Live")}</Chip.Label>
            </Chip>
          </div>
          <div className="flex items-center gap-2 pt-0.5 text-xs text-muted">
            {usage.loading && usage.data ? <Updating label={t("Refreshing usage…")} /> : null}
            <span>{t("Refreshes every 45s")}</span>
          </div>
        </header>
        {usage.loading && !usage.data ? (
          <SkeletonTable rows={8} columns={9} />
        ) : usage.error ? (
          <ErrorNote error={usage.error} />
        ) : loadedRows.length === 0 ? (
          <Empty title={t("No requests in this window")}>
            {t("Try a wider window, or clear the key and end-user filters.")}
          </Empty>
        ) : rows.length === 0 ? (
          <Empty
            title={t("No requests match your search")}
            action={
              <Button type="button" variant="ghost" onPress={() => setSearchText("")}>
                {t("Clear search")}
              </Button>
            }
          >
            {t("Try a different model, key or status.")}
          </Empty>
        ) : (
          <>
            <div className="px-4 pb-1">
              <Table>
                <Table.ScrollContainer>
                  <Table.Content aria-label={t("Recent requests")} className="min-w-[980px]">
                    <Table.Header className="bg-surface-secondary [&_th]:h-10 [&_th]:py-2 [&_th]:text-xs [&_th]:font-normal [&_th]:text-muted [&_th:first-child]:rounded-l-full [&_th:last-child]:rounded-r-full">
                      <Table.Column isRowHeader>{t("Time")}</Table.Column>
                      <Table.Column>{t("Key")}</Table.Column>
                      <Table.Column>{t("Model")}</Table.Column>
                      <Table.Column>{t("End user")}</Table.Column>
                      <Table.Column>{t("Tokens")}</Table.Column>
                      <Table.Column>{t("Cost")}</Table.Column>
                      <Table.Column>{t("Latency")}</Table.Column>
                      <Table.Column>{t("Status")}</Table.Column>
                      <Table.Column>{t("Request ID")}</Table.Column>
                    </Table.Header>
                    <Table.Body>
                      {displayed.map((row) => {
                        const code = statusLabel(row);
                        const okStatus = code.startsWith("2");
                        const tokenText =
                          row.prompt_tokens != null || row.completion_tokens != null
                            ? `${num(row.prompt_tokens ?? 0)} / ${num(row.completion_tokens ?? 0)}`
                            : num(row.total_tokens);
                        return (
                          <Table.Row key={row.id} id={row.id}>
                            <Table.Cell className="whitespace-nowrap font-mono text-xs text-muted">
                              <span title={when(row.at)}>
                                {new Date(row.at).toLocaleTimeString([], {
                                  hour: "2-digit",
                                  minute: "2-digit",
                                  second: "2-digit",
                                  hour12: false,
                                })}
                              </span>
                            </Table.Cell>
                            <Table.Cell>
                              <span className="whitespace-nowrap text-[13px] font-medium text-foreground">
                                {row.key_name ?? row.key_id ?? "—"}
                              </span>
                            </Table.Cell>
                            <Table.Cell className="max-w-[210px]">
                              <span className="block truncate text-[13px] text-foreground" title={row.model ?? ""}>
                                {row.model ?? "—"}
                              </span>
                            </Table.Cell>
                            <Table.Cell className="max-w-[150px] font-mono text-xs text-muted">
                              {row.end_user ? (
                                <a
                                  className="block truncate text-muted hover:text-accent hover:underline"
                                  href={`/usage?endUser=${encodeURIComponent(row.end_user)}`}
                                >
                                  {row.end_user}
                                </a>
                              ) : (
                                "—"
                              )}
                            </Table.Cell>
                            <Table.Cell className="whitespace-nowrap tabular-nums text-[13px] text-foreground">
                              {tokenText}
                            </Table.Cell>
                            <Table.Cell className="whitespace-nowrap tabular-nums text-[13px] text-foreground">
                              {usd(row.cost_usd)}
                            </Table.Cell>
                            <Table.Cell className="whitespace-nowrap tabular-nums text-[13px] text-muted">
                              {ms(row.latency_ms)}
                            </Table.Cell>
                            <Table.Cell>
                              <Chip
                                color={okStatus ? "success" : "danger"}
                                variant="soft"
                                size="sm"
                                title={row.error_message ?? row.request_id ?? undefined}
                              >
                                <Chip.Label className="px-0 text-xs tabular-nums">{code}</Chip.Label>
                              </Chip>
                            </Table.Cell>
                            <Table.Cell className="max-w-[130px] font-mono text-xs text-muted">
                              <span className="block truncate" title={row.request_id ?? row.upstream_request_id ?? ""}>
                                {row.request_id ?? row.upstream_request_id ?? "—"}
                              </span>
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
                {t("Showing {first}–{last} of {count} requests", {
                  first: firstShown,
                  last: lastShown,
                  count: num(total),
                })}
              </span>
              <div className="flex items-center gap-1">
                <Button
                  size="sm"
                  variant="ghost"
                  className="h-8 rounded-lg px-2.5 text-xs text-muted data-[hover=true]:text-foreground"
                  isDisabled={!paged || currentPageNumber === 0}
                  onPress={() => update({ page: Math.max(0, currentPageNumber - 1) })}
                >
                  {t("Previous")}
                </Button>
                {pageNumbers.map((index) => (
                  <Button
                    key={index}
                    size="sm"
                    variant="ghost"
                    aria-label={t("Page {page}", { page: index + 1 })}
                    aria-current={currentPageNumber === index ? "page" : undefined}
                    className={
                      currentPageNumber === index
                        ? "size-7 min-w-7 rounded-lg bg-accent p-0 text-xs font-medium text-accent-foreground"
                        : "size-7 min-w-7 rounded-lg p-0 text-xs font-normal text-muted data-[hover=true]:bg-surface-secondary data-[hover=true]:text-foreground"
                    }
                    onPress={() => update({ page: index })}
                  >
                    {index + 1}
                  </Button>
                ))}
                <Button
                  size="sm"
                  variant="ghost"
                  className="h-8 rounded-lg px-2.5 text-xs text-muted data-[hover=true]:text-foreground"
                  isDisabled={!hasMore}
                  onPress={() => update({ page: currentPageNumber + 1 })}
                >
                  {t("Next")}
                </Button>
              </div>
            </div>
          </>
        )}
      </Card>
    </>
  );
}
