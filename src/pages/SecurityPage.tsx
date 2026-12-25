import { useMemo, useState } from "react";
import { useNavigate } from "@tanstack/react-router";
import { Button, Card, Chip, Label, SearchField, Table } from "@heroui/react";
import { api, send } from "../api";
import { useAsync } from "../useAsync";
import { useI18n } from "../i18n";
import { num, when } from "../format";
import { downloadCsv, stampedName, toCsv } from "../lib/csv";
import { Empty, SkeletonTable } from "../components/ui";
import { CircleAlert, Pencil, Search, Trash2 } from "../components/icons";
import { ConfirmDialog } from "../components/ConfirmDialog";
import { useToast } from "../components/Toast";
import { ErrorNote } from "../components/ErrorNote";
import type { IpRuleRow, UsagePage as UsagePageData } from "../types";

const PAGE_SIZE = 9;

function ipv4InCidr(ip: string, cidr: string): boolean {
  const [range, bitsRaw] = cidr.split("/");
  const bits = Number(bitsRaw ?? 32);
  const ipv4 = /^\d+\.\d+\.\d+\.\d+$/;
  if (!ipv4.test(ip) || !ipv4.test(range)) return ip === range;
  const toInt = (addr: string) =>
    addr.split(".").reduce((acc, part) => ((acc << 8) + Number(part)) >>> 0, 0);
  const mask = bits === 0 ? 0 : (~0 << (32 - bits)) >>> 0;
  return (toInt(ip) & mask) === (toInt(range) & mask);
}

function SummaryStat({
  label,
  value,
  sub,
}: {
  label: string;
  value: string;
  sub?: string;
}) {
  return (
    <Card className="gap-1.5 rounded-2xl border border-separator bg-surface p-4 text-foreground shadow-surface">
      <span className="text-xs text-muted">{label}</span>
      <span className="text-[24px] font-medium leading-8 tabular-nums text-foreground">{value}</span>
      {sub ? <span className="text-xs leading-4 text-muted">{sub}</span> : null}
    </Card>
  );
}

/** Per-request attribution: which key, from which address, with which user agent. */
export function SecurityPage() {
  const { t } = useI18n();
  const [query, setQuery] = useState("");
  const usage = useAsync(
    (signal) => api<UsagePageData>("/admin/usage?window=24h&limit=200", { signal }),
    [],
    "admin:security",
  );

  const toast = useToast();
  const navigate = useNavigate();
  const ipRules = useAsync(() => api<IpRuleRow[]>("/admin/ip-rules"), [], "admin:ip-rules");
  const [page, setPage] = useState(0);
  const [blocking, setBlocking] = useState<string | null>(null);
  const [blockBusy, setBlockBusy] = useState(false);
  const [blockError, setBlockError] = useState<unknown>(null);

  const allRows = useMemo(() => usage.data?.data ?? [], [usage.data]);

  const rows = useMemo(() => {
    const needle = query.trim().toLowerCase();
    if (!needle) return allRows;
    return allRows.filter((row) =>
      [row.key_name, row.client_ip, row.user_agent, row.model, row.request_id]
        .filter(Boolean)
        .some((value) => String(value).toLowerCase().includes(needle)));
  }, [allRows, query]);

  const ipRows = useMemo(() => {
    const groups = new Map<
      string,
      {
        ip: string;
        requests: number;
        errors: number;
        keys: Set<string>;
        userAgents: Set<string>;
        lastAt: string | null;
      }
    >();
    for (const row of rows) {
      const ip = row.client_ip?.trim() || "—";
      let group = groups.get(ip);
      if (!group) {
        group = { ip, requests: 0, errors: 0, keys: new Set(), userAgents: new Set(), lastAt: null };
        groups.set(ip, group);
      }
      group.requests += 1;
      if (row.status === "error") group.errors += 1;
      const key = row.key_name ?? (row.key_id != null ? String(row.key_id) : "");
      if (key) group.keys.add(key);
      if (row.user_agent) group.userAgents.add(row.user_agent);
      if (row.at && (!group.lastAt || new Date(row.at).getTime() > new Date(group.lastAt).getTime())) {
        group.lastAt = row.at;
      }
    }
    return [...groups.values()].sort(
      (a, b) => b.requests - a.requests || a.ip.localeCompare(b.ip),
    );
  }, [rows]);

  const userAgents = useMemo(() => {
    const groups = new Map<string, { agent: string; requests: number }>();
    for (const row of rows) {
      const agent = row.user_agent?.trim() || "—";
      const group = groups.get(agent) ?? { agent, requests: 0 };
      group.requests += 1;
      groups.set(agent, group);
    }
    return [...groups.values()].sort(
      (a, b) => b.requests - a.requests || a.agent.localeCompare(b.agent),
    );
  }, [rows]);

  const signals = useMemo(() => {
    const errorRows = rows.filter((row) => row.status === "error");
    const errorsByCode = new Map<string, number>();
    for (const row of errorRows) {
      const code = row.error_code || "error";
      errorsByCode.set(code, (errorsByCode.get(code) ?? 0) + 1);
    }
    const topError = [...errorsByCode.entries()].sort((a, b) => b[1] - a[1])[0];
    const withoutIp = rows.filter((row) => !row.client_ip).length;
    const withoutAgent = rows.filter((row) => !row.user_agent).length;
    const keys = new Set<string>();
    for (const row of rows) {
      const key = row.key_name ?? (row.key_id != null ? String(row.key_id) : "");
      if (key) keys.add(key);
    }
    return {
      errorCount: errorRows.length,
      topError,
      withoutIp,
      withoutAgent,
      keys: keys.size,
    };
  }, [rows]);

  const hasData = usage.data !== null;
  const maxAgentRequests = userAgents[0]?.requests ?? 1;
  const totalRequests = usage.data?.total ?? allRows.length;
  const denyRules = (ipRules.data ?? []).filter((rule) => rule.enabled && rule.action === "deny");
  const authFailures = rows.filter((row) => {
    if (row.status !== "error") return false;
    const code = `${row.error_code ?? ""} ${row.error_message ?? ""}`.toLowerCase();
    return /auth|unauthor|forbidden|401|403/.test(code);
  }).length;

  function statusOf(ip: string, errorRatio: number): { label: string; color: "danger" | "warning" | "success" } {
    if (denyRules.some((rule) => ipv4InCidr(ip, rule.cidr))) {
      return { label: t("Blocked"), color: "danger" };
    }
    if (errorRatio >= 0.02) return { label: t("Watch"), color: "warning" };
    return { label: t("Allow"), color: "success" };
  }

  async function blockIp(ip: string) {
    setBlockBusy(true);
    setBlockError(null);
    try {
      await send("POST", "/admin/ip-rules", {
        cidr: ip.includes("/") ? ip : `${ip}/32`,
        scope: "all",
        action: "deny",
        note: t("Blocked from Security"),
      });
      toast.success(t("Blocked {ip}.", { ip }));
      setBlocking(null);
      await ipRules.reload();
    } catch (e) {
      setBlockError(e);
    } finally {
      setBlockBusy(false);
    }
  }

  const pageCount = Math.max(1, Math.ceil(ipRows.length / PAGE_SIZE));
  const currentPage = Math.min(page, pageCount - 1);
  const pagedIpRows = ipRows.slice(currentPage * PAGE_SIZE, (currentPage + 1) * PAGE_SIZE);
  const firstShown = ipRows.length === 0 ? 0 : currentPage * PAGE_SIZE + 1;
  const lastShown = Math.min(ipRows.length, (currentPage + 1) * PAGE_SIZE);
  const pageNumbers = Array.from({ length: Math.min(pageCount, 3) }, (_, index) => index);
  const signalItems = [
    {
      id: "burst",
      title: t("Burst of errors from {ip}", { ip: ipRows.find((group) => group.errors > 0)?.ip ?? "—" }),
      sub: t("{count} failed calls in the last 24 hours", { count: signals.errorCount }),
      at: rows[0]?.at ?? null,
      tone: "bad" as const,
    },
    {
      id: "no-ip",
      title: t("Requests without a client IP"),
      sub: t("{count} calls could not be attributed", { count: signals.withoutIp }),
      at: rows[0]?.at ?? null,
      tone: "warn" as const,
    },
    {
      id: "auth",
      title: t("Authentication failures"),
      sub: t("{count} responses were rejected", { count: authFailures }),
      at: rows[0]?.at ?? null,
      tone: "bad" as const,
    },
    {
      id: "agent",
      title: t("Client without a user agent"),
      sub: t("{count} calls sent no agent string", { count: signals.withoutAgent }),
      at: rows[0]?.at ?? null,
      tone: "warn" as const,
    },
  ];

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
      <header className="mb-4 flex flex-wrap items-start justify-between gap-3">
        <div className="flex min-w-0 flex-col gap-1.5">
          <h1 className="m-0 text-[28px] font-medium leading-tight  text-foreground">
            {t("Security")}
          </h1>
          <p className="m-0 max-w-[74ch] text-[13px] leading-relaxed text-muted">
            {t("Requests by key, IP address, user agent and request id. Spot anomalies before they become incidents.")}
          </p>
        </div>
        <div className="ml-auto flex flex-wrap items-center gap-2">
          <Button
            type="button"
            className="h-9 rounded-[10px] px-4 text-[13px] font-medium"
            onPress={() => navigate({ to: "/ip-access" })}
          >
            {t("Add IP rule")}
          </Button>
          <Button
            type="button"
            variant="secondary"
            className="h-9 rounded-[10px] border border-separator bg-surface px-4 text-[13px] font-normal text-foreground"
            onPress={exportCsv}
            isDisabled={rows.length === 0}
          >
            {t("Export signals")}
          </Button>
        </div>
      </header>

      <div className="mb-5 grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <SummaryStat
          label={t("Requests 24h")}
          value={hasData ? num(totalRequests) : "—"}
          sub={hasData ? t("across {count} IPs", { count: num(ipRows.length) }) : undefined}
        />
        <SummaryStat
          label={t("Flagged")}
          value={hasData ? num(signals.errorCount) : "—"}
          sub={hasData ? t("needs review") : undefined}
        />
        <SummaryStat
          label={t("Blocked IPs")}
          value={ipRules.data ? num(denyRules.length) : "—"}
          sub={t("active deny rules")}
        />
        <SummaryStat
          label={t("Auth failures")}
          value={hasData ? num(authFailures) : "—"}
          sub={t("rejected console and API calls")}
        />
      </div>

      <div className="grid grid-cols-1 items-start gap-4 xl:grid-cols-[minmax(0,2fr)_minmax(0,1fr)]">
        <Card className="gap-0 overflow-hidden rounded-2xl border border-separator bg-surface p-0 text-foreground shadow-surface">
          <div className="flex flex-wrap items-start justify-between gap-3 px-5 pb-3.5 pt-5">
            <div className="min-w-0">
              <h2 className="m-0 text-[18px] font-medium leading-6  text-foreground">
                {t("Requests by IP")}
              </h2>
              <p className="m-0 mt-0.5 text-xs leading-4 text-muted">
                {t("Top addresses in the last 24 hours")}
              </p>
            </div>
            <SearchField
              value={query}
              onChange={(value) => {
                setQuery(value);
                setPage(0);
              }}
              className="w-[260px] max-w-full"
              variant="secondary"
            >
              <Label className="sr-only">{t("Filter")}</Label>
              <SearchField.Group className="h-9 rounded-[10px]">
                <SearchField.SearchIcon>
                  <Search size={15} aria-hidden="true" />
                </SearchField.SearchIcon>
                <SearchField.Input placeholder={t("Filter by IP or ASN…")} />
                <SearchField.ClearButton />
              </SearchField.Group>
            </SearchField>
          </div>

          {usage.loading && !usage.data ? (
            <SkeletonTable rows={9} columns={7} />
          ) : usage.error ? (
            <ErrorNote error={usage.error} />
          ) : ipRows.length === 0 ? (
            <Empty title={t("No matching calls")}>
              {t("Try a wider window on the Usage page, or clear the filter.")}
            </Empty>
          ) : (
            <>
              <Table>
                <Table.ScrollContainer>
                  <Table.Content aria-label={t("Requests by IP")} className="min-w-[860px]">
                    <Table.Header className="bg-surface-secondary [&_th]:h-10 [&_th]:py-2 [&_th]:text-xs [&_th]:font-normal [&_th]:text-muted [&_th:first-child]:rounded-l-full [&_th:last-child]:rounded-r-full">
                      <Table.Column isRowHeader>{t("IP address")}</Table.Column>
                      <Table.Column className="text-right">{t("Requests")}</Table.Column>
                      <Table.Column className="text-right">{t("Share")}</Table.Column>
                      <Table.Column className="text-right">{t("Errors")}</Table.Column>
                      <Table.Column>{t("Last seen")}</Table.Column>
                      <Table.Column>{t("Status")}</Table.Column>
                      <Table.Column className="w-[86px] text-right">{t("Actions")}</Table.Column>
                    </Table.Header>
                    <Table.Body>
                      {pagedIpRows.map((group) => {
                        const ratio = group.requests / Math.max(1, rows.length);
                        const errorRatio = group.requests > 0 ? group.errors / group.requests : 0;
                        const status = statusOf(group.ip, errorRatio);
                        return (
                          <Table.Row key={group.ip} id={group.ip}>
                            <Table.Cell>
                              <span className="block font-mono text-[13px] font-medium text-foreground">{group.ip}</span>
                              <span className="block text-xs leading-4 text-muted">
                                {group.keys.size > 0
                                  ? `${group.keys.size} ${group.keys.size === 1 ? t("key") : t("keys")}`
                                  : t("unknown source")}
                              </span>
                            </Table.Cell>
                            <Table.Cell className="text-right tabular-nums text-[13px] text-foreground">
                              {num(group.requests)}
                            </Table.Cell>
                            <Table.Cell className="text-right tabular-nums text-[13px] text-muted">
                              {(ratio * 100).toFixed(1)}%
                            </Table.Cell>
                            <Table.Cell
                              className={`text-right tabular-nums text-[13px] ${
                                group.errors > 0 ? "text-danger" : "text-muted"
                              }`}
                            >
                              {(errorRatio * 100).toFixed(2)}%
                            </Table.Cell>
                            <Table.Cell className="whitespace-nowrap text-xs text-muted">
                              {when(group.lastAt)}
                            </Table.Cell>
                            <Table.Cell>
                              <Chip color={status.color} variant="soft" size="sm">
                                <Chip.Label className="px-0 text-xs">{status.label}</Chip.Label>
                              </Chip>
                            </Table.Cell>
                            <Table.Cell className="text-right">
                              <div className="flex items-center justify-end gap-0.5">
                                <Button
                                  isIconOnly
                                  size="sm"
                                  variant="ghost"
                                  className="size-7 min-w-7 rounded-lg text-muted data-[hover=true]:text-foreground"
                                  aria-label={t("Edit IP rules for {ip}", { ip: group.ip })}
                                  onPress={() => navigate({ to: "/ip-access" })}
                                >
                                  <Pencil size={14} />
                                </Button>
                                <Button
                                  isIconOnly
                                  size="sm"
                                  variant="ghost"
                                  className="size-7 min-w-7 rounded-lg text-danger data-[hover=true]:bg-danger-soft"
                                  aria-label={t("Block {ip}", { ip: group.ip })}
                                  onPress={() => {
                                    setBlockError(null);
                                    setBlocking(group.ip);
                                  }}
                                >
                                  <Trash2 size={14} />
                                </Button>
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
                  {t("Showing {first}–{last} of {count} IP addresses", {
                    first: firstShown,
                    last: lastShown,
                    count: ipRows.length,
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

        <div className="flex min-w-0 flex-col gap-4">
          <Card className="gap-0 rounded-2xl border border-separator bg-surface p-5 text-foreground shadow-surface">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <h2 className="m-0 text-[18px] font-medium leading-6  text-foreground">
                  {t("Signals")}
                </h2>
                <Chip color="accent" variant="soft" size="sm">
                  <Chip.Label className="px-0 text-xs font-medium">
                    {signalItems.length} {t("open")}
                  </Chip.Label>
                </Chip>
              </div>
              <span className="text-xs text-muted">{t("Last 24 hours")}</span>
            </div>
            <div className="mt-2 flex flex-col">
              {usage.loading && !usage.data ? (
                <SkeletonTable rows={4} columns={2} />
              ) : usage.error ? (
                <ErrorNote error={usage.error} />
              ) : rows.length === 0 ? (
                <Empty title={t("No signals")}>{t("No calls matched the current filter.")}</Empty>
              ) : (
                signalItems.map((item) => (
                  <div
                    key={item.id}
                    className="flex items-start gap-3 border-b border-separator py-3 last:border-b-0"
                  >
                    <span
                      className={`mt-0.5 grid size-7 shrink-0 place-items-center rounded-lg ${
                        item.tone === "bad"
                          ? "bg-danger-soft text-danger-soft-foreground"
                          : "bg-warning-soft text-warning-soft-foreground"
                      }`}
                    >
                      <CircleAlert size={14} />
                    </span>
                    <div className="min-w-0 flex-1">
                      <div className="truncate text-[13px] font-medium text-foreground">{item.title}</div>
                      <div className="truncate text-xs leading-4 text-muted">{item.sub}</div>
                    </div>
                    <span className="shrink-0 text-xs text-muted">{when(item.at)}</span>
                  </div>
                ))
              )}
            </div>
          </Card>

          <Card className="gap-0 rounded-2xl border border-separator bg-surface p-5 text-foreground shadow-surface">
            <h2 className="m-0 text-[18px] font-medium leading-6  text-foreground">
              {t("User agent mix")}
            </h2>
            <p className="m-0 mt-0.5 text-xs leading-4 text-muted">
              {t("share of requests · last 24h")}
            </p>
            <div className="mt-3 flex flex-col gap-3">
              {userAgents.length === 0 ? (
                <span className="text-xs text-muted">{t("No user agents")}</span>
              ) : (
                userAgents.slice(0, 6).map((agent) => (
                  <div key={agent.agent} className="flex flex-col gap-1">
                    <div className="flex items-center justify-between gap-2 text-xs">
                      <span className="truncate text-foreground" title={agent.agent}>
                        {agent.agent}
                      </span>
                      <span className="shrink-0 tabular-nums text-muted">
                        {Math.round((agent.requests / Math.max(1, rows.length)) * 100)}%
                      </span>
                    </div>
                    <span className="h-1.5 overflow-hidden rounded-full bg-default-soft">
                      <span
                        className="block h-full rounded-full bg-accent"
                        style={{ width: `${Math.round((agent.requests / maxAgentRequests) * 100)}%` }}
                      />
                    </span>
                  </div>
                ))
              )}
            </div>
          </Card>
        </div>
      </div>

      {blocking ? (
        <ConfirmDialog
          title={t("Block {ip}?", { ip: blocking })}
          lede="A deny rule stops every request from this address at the gateway. You can remove it again under IP access."
          confirmLabel={t("Block IP")}
          busy={blockBusy}
          error={blockError}
          summary={t("{ip} will be added as a deny rule.", { ip: blocking })}
          onConfirm={() => void blockIp(blocking)}
          onClose={() => {
            if (!blockBusy) setBlocking(null);
          }}
        />
      ) : null}
    </>
  );
}
