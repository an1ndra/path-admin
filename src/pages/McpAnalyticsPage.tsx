import { useState, type ReactNode } from "react";
import {
  Button,
  Card,
  Chip,
  Input,
  Label,
  Table,
  TextField,
  ToggleButton,
  ToggleButtonGroup,
} from "@heroui/react";
import { Activity, BarChart3, Boxes, CircleAlert, RefreshCw } from "../components/icons";
import { api } from "../api";
import { useAsync } from "../useAsync";
import { SkeletonTable, Updating } from "../components/ui";
import { Bars, Line, MultiLine, Ranked, type Bar } from "../components/chart";
import { clock, ms, num, when } from "../format";
import { downloadCsv, stampedName, toCsv } from "../lib/csv";
import { useI18n } from "../i18n";
import type { McpCallRow, McpStats } from "../types";

const WINDOWS = [
  ["24h", "24h"],
  ["48h", "48h"],
  ["3d", "3d"],
  ["7d", "7d"],
  ["30d", "30d"],
] as const;

const DAY_MS = 24 * 60 * 60 * 1000;

/** yyyy-mm-dd in local time, the format a date input speaks. */
function isoDay(date: Date): string {
  const local = new Date(date.getTime() - date.getTimezoneOffset() * 60_000);
  return local.toISOString().slice(0, 10);
}

type Metric = "requests" | "failures" | "latency" | "all";

type ChipTone = "neutral" | "good" | "bad";

function StatusChip({ tone = "neutral", children }: { tone?: ChipTone; children: ReactNode }) {
  const color = tone === "good" ? "success" : tone === "bad" ? "danger" : "default";
  return (
    <Chip color={color} variant="soft" size="sm">
      <Chip.Label className="px-0 text-xs">{children}</Chip.Label>
    </Chip>
  );
}

function SectionCard({
  title,
  hint,
  actions,
  className = "",
  children,
}: {
  title: string;
  hint?: string;
  actions?: ReactNode;
  className?: string;
  children: ReactNode;
}) {
  return (
    <Card className={`gap-0 overflow-hidden rounded-2xl border border-separator bg-surface p-0 text-foreground shadow-surface ${className}`}>
      <Card.Header className="flex flex-row flex-wrap items-center justify-between gap-x-4 gap-y-2 px-5 pb-3.5 pt-5">
        <div className="flex min-w-0 flex-wrap items-baseline gap-2">
          <Card.Title className="text-[15px] font-medium text-foreground">{title}</Card.Title>
          {hint ? <Card.Description className="text-xs text-muted">{hint}</Card.Description> : null}
        </div>
        {actions ? <div className="flex flex-wrap items-center gap-2">{actions}</div> : null}
      </Card.Header>
      <Card.Content className="min-w-0 gap-0">{children}</Card.Content>
    </Card>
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
  icon?: ReactNode;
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

function EmptyMessage({ children }: { children: ReactNode }) {
  return <p className="m-0 px-5 py-5 text-sm text-muted">{children}</p>;
}

/**
 * MCP call analytics: KPIs, the calls-over-time chart, per-server and per-tool rankings,
 * and the most recent calls. Reads GET /admin/mcp/stats and /admin/mcp/calls.
 */
export function McpAnalyticsPage() {
  const { t } = useI18n();
  const [windowPreset, setWindowPreset] = useState<string>("24h");
  const [customActive, setCustomActive] = useState(false);
  const [customOpen, setCustomOpen] = useState(false);
  const [from, setFrom] = useState(() => isoDay(new Date(Date.now() - 6 * DAY_MS)));
  const [to, setTo] = useState(() => isoDay(new Date()));
  const [metric, setMetric] = useState<Metric>("requests");
  const [view, setView] = useState<"bars" | "line">("bars");
  const stats = useAsync(
    () => api<McpStats>(`/admin/mcp/stats?window=${windowPreset}`),
    [windowPreset],
    `admin:mcp:stats:${windowPreset}`,
  );
  const calls = useAsync(
    () => api<{ data: McpCallRow[] }>("/admin/mcp/calls?limit=20"),
    [],
    "admin:mcp:calls",
  );

  const data = stats.data;
  const bars: Bar[] = (data?.series ?? []).map((point) => {
    const at = new Date(point.from);
    const daily = (data?.bucket_seconds ?? 3600) >= 86400;
    const value =
      metric === "latency" ? point.p95_latency_ms : metric === "failures" ? point.failures : point.requests;
    return {
      label: daily
        ? at.toLocaleDateString(undefined, { month: "short", day: "numeric" })
        : at.toLocaleTimeString(undefined, { hour: "2-digit", minute: "2-digit" }),
      value,
      title: t("{when} · {count} calls · {errors} errors · p95 {latency}", { when: when(point.from), count: num(point.requests), errors: num(point.failures), latency: ms(point.p95_latency_ms) }),
    };
  });

  const callRows = calls.data?.data ?? [];
  const toolServer = new Map<string, string>();
  for (const row of callRows) {
    if (row.tool && row.server) toolServer.set(row.tool, row.server);
  }
  const errorGroups = new Map<
    string,
    { key: string; server: string; error: string; count: number; lastAt: string }
  >();
  for (const row of callRows) {
    if (row.ok) continue;
    const server = row.server ?? "—";
    const error = row.error_code ?? "error";
    const key = `${server}|${error}`;
    const group = errorGroups.get(key);
    if (group) {
      group.count += 1;
      if (new Date(row.at).getTime() > new Date(group.lastAt).getTime()) group.lastAt = row.at;
    } else {
      errorGroups.set(key, { key, server, error, count: 1, lastAt: row.at });
    }
  }
  const recentErrorGroups = [...errorGroups.values()]
    .sort((a, b) => new Date(b.lastAt).getTime() - new Date(a.lastAt).getTime())
    .slice(0, 6);

  function exportCsv() {
    const csv = toCsv<McpCallRow>(
      [
        { key: "at", header: t("When"), value: (row) => row.at },
        { key: "key", header: t("Key"), value: (row) => row.key_name ?? "" },
        { key: "server", header: t("Server"), value: (row) => row.server ?? "" },
        { key: "tool", header: t("Tool"), value: (row) => row.tool ?? "" },
        { key: "ok", header: t("Result"), value: (row) => (row.ok ? "ok" : (row.error_code ?? "error")) },
        { key: "latency", header: t("Latency"), value: (row) => row.latency_ms ?? "" },
        { key: "request", header: t("Request ID"), value: (row) => row.request_id ?? "" },
      ],
      callRows,
    );
    downloadCsv(stampedName("mcp-calls"), csv);
  }

  return (
    <>
      <header className="mb-4 flex flex-wrap items-start justify-between gap-3">
        <div className="flex min-w-0 flex-col gap-1.5">
          <h1 className="m-0 text-[28px] font-medium leading-tight  text-foreground">
            {t("MCP analytics")}
          </h1>
          <p className="m-0 max-w-[74ch] text-[13px] leading-relaxed text-muted">
            {t("Per-tool latency, error breakdown and caller attribution across every connected MCP server.")}
          </p>
        </div>
        <div className="ml-auto flex flex-wrap items-center gap-2">
          <Button
            type="button"
            variant="secondary"
            className="h-9 rounded-[10px] border border-separator bg-surface px-4 text-[13px] font-normal text-foreground"
            onPress={exportCsv}
            isDisabled={(calls.data?.data ?? []).length === 0}
          >
            {t("Export CSV")}
          </Button>
        </div>
      </header>

      <div className="mb-4 flex flex-wrap items-center gap-2">
        <ToggleButtonGroup
          selectionMode="single"
          size="sm"
          selectedKeys={customActive ? new Set() : new Set([windowPreset])}
          onSelectionChange={(keys) => {
            const next = [...keys][0];
            if (next === undefined) return;
            setCustomActive(false);
            setCustomOpen(false);
            setWindowPreset(String(next));
          }}
          aria-label={t("Time range")}
          className="rounded-[10px] border border-separator bg-surface-secondary p-1"
        >
          {WINDOWS.map(([id, label]) => (
            <ToggleButton
              key={id}
              id={id}
              aria-label={t("Last {label}", { label })}
              className="rounded-[10px] px-3 text-xs"
            >
              {label}
            </ToggleButton>
          ))}
        </ToggleButtonGroup>
        <div className="relative flex items-center gap-2">
          <ToggleButton
            id="custom"
            size="sm"
            isSelected={customActive}
            aria-expanded={customOpen}
            aria-controls="mcp-custom-range"
            aria-haspopup="dialog"
            onPress={() => setCustomOpen((open) => !open)}
            className="rounded-[10px] border border-separator bg-surface-secondary px-3 text-xs"
          >
            {t("Custom")}
          </ToggleButton>
          {customOpen ? (
            <div
              id="mcp-custom-range"
              role="group"
              aria-label={t("Custom date range")}
              className="absolute left-0 top-[calc(100%+8px)] z-40 flex w-72 flex-col gap-3 rounded-2xl border border-separator bg-overlay p-3.5 shadow-overlay"
            >
              <TextField className="flex flex-col gap-1.5" value={from} onChange={setFrom}>
                <Label className="text-xs font-medium   text-muted">
                  {t("From")}
                </Label>
                <Input type="date" max={to} className="w-full" />
              </TextField>
              <TextField className="flex flex-col gap-1.5" value={to} onChange={setTo}>
                <Label className="text-xs font-medium   text-muted">
                  {t("To")}
                </Label>
                <Input type="date" min={from} className="w-full" />
              </TextField>
              <Button
                type="button"
                variant="primary"
                size="sm"
                isDisabled={!from || !to || from > to}
                onPress={() => {
                  const span =
                    Math.round((new Date(`${to}T00:00:00`).getTime() - new Date(`${from}T00:00:00`).getTime()) / DAY_MS) + 1;
                  setCustomActive(true);
                  setCustomOpen(false);
                  setWindowPreset(`${Math.max(1, span)}d`);
                }}
              >
                {t("Apply")}
              </Button>
              <span className="text-xs text-muted">{t("Counts the last N days ending now.")}</span>
            </div>
          ) : null}
        </div>
        <span
          className="inline-flex items-center gap-1.5 text-xs text-muted"
          title={t("Last successful load: {when}", { when: stats.updatedAt ? new Date(stats.updatedAt).toLocaleString() : t("never") })}
          aria-live="polite"
        >
          <span
            className={
              stats.updatedAt && Date.now() - stats.updatedAt < 120_000
                ? "size-1.5 rounded-full bg-success"
                : "size-1.5 rounded-full bg-warning"
            }
            aria-hidden="true"
          />
          {stats.updatedAt ? `${t("as of")} ${clock(stats.updatedAt)}` : t("Loading…")}
        </span>
        <Button
          type="button"
          variant="ghost"
          size="sm"
          className="ml-auto h-8 rounded-[10px] px-3 text-xs"
          onPress={() => stats.reload()}
          isDisabled={stats.loading}
        >
          <RefreshCw size={13} aria-hidden="true" />
          {t("Refresh")}
        </Button>
      </div>

      <div className="mb-5 grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <StatCard
          label={t("Calls 24h")}
          value={data ? num(data.requests) : "—"}
          sub={
            data
              ? `${num(Math.round((data.request_bytes + data.response_bytes) / 1024))} KiB · ${num(data.ok)} ${t("ok")}`
              : undefined
          }
          icon={<Activity size={15} />}
          tone="accent"
        />
        <StatCard
          label={t("Tools invoked")}
          value={data ? num(data.by_tool.length) : "—"}
          sub={data ? t("distinct tools called") : undefined}
          icon={<Boxes size={15} />}
          tone="accent"
        />
        <StatCard
          label={t("Error rate")}
          value={data ? `${(data.error_rate * 100).toFixed(2)}%` : "—"}
          sub={data ? `${num(data.errors)} ${t("failed tool calls")}` : undefined}
          icon={<CircleAlert size={15} />}
          tone="warning"
        />
        <StatCard
          label={t("P95 latency")}
          value={data ? ms(data.p95_latency_ms) : "—"}
          sub={data ? `p50 ${ms(data.p50_latency_ms)}` : undefined}
          icon={<BarChart3 size={15} />}
          tone="success"
        />
      </div>

      <div className="mb-5 grid grid-cols-1 items-start gap-4 xl:grid-cols-[minmax(0,2fr)_minmax(0,1fr)]">
        <SectionCard
          title={t("Top tools by call volume")}
          hint={`${t("Last 24h")} · ${t("all connected servers")}`}
          actions={
            <Chip color="success" variant="soft" size="sm">
              <Chip.Label className="px-0 text-xs font-medium">{t("Live")}</Chip.Label>
            </Chip>
          }
        >
          {data && data.by_tool.length > 0 ? (
            <Table>
              <Table.ScrollContainer>
                <Table.Content aria-label={t("Top tools by call volume")} className="min-w-[560px]">
                  <Table.Header className="bg-surface-secondary [&_th]:h-10 [&_th]:py-2 [&_th]:text-xs [&_th]:font-normal [&_th]:text-muted [&_th:first-child]:rounded-l-full [&_th:last-child]:rounded-r-full">
                    <Table.Column isRowHeader>{t("Tool")}</Table.Column>
                    <Table.Column>{t("Server")}</Table.Column>
                    <Table.Column className="text-right">{t("Calls")}</Table.Column>
                    <Table.Column className="text-right">{t("Success")}</Table.Column>
                    <Table.Column className="text-right">{t("P95")}</Table.Column>
                    <Table.Column className="text-right">{t("Errors")}</Table.Column>
                  </Table.Header>
                  <Table.Body>
                    {data.by_tool.slice(0, 8).map((row) => {
                      const success =
                        row.requests > 0 ? ((row.requests - row.errors) / row.requests) * 100 : null;
                      return (
                        <Table.Row key={row.tool} id={row.tool}>
                          <Table.Cell className="max-w-[220px]">
                            <span className="block truncate font-mono text-[13px] font-medium text-foreground" title={row.tool}>
                              {row.tool}
                            </span>
                          </Table.Cell>
                          <Table.Cell className="text-xs text-muted">
                            <span className="block max-w-[160px] truncate">{toolServer.get(row.tool) ?? "—"}</span>
                          </Table.Cell>
                          <Table.Cell className="text-right tabular-nums text-[13px] text-foreground">
                            {num(row.requests)}
                          </Table.Cell>
                          <Table.Cell className="text-right tabular-nums text-[13px] text-muted">
                            {success === null ? "—" : `${success.toFixed(1)}%`}
                          </Table.Cell>
                          <Table.Cell className="text-right tabular-nums text-[13px] text-muted">—</Table.Cell>
                          <Table.Cell className="text-right">
                            {row.errors > 0 ? (
                              <span className="tabular-nums text-[13px] text-danger">{num(row.errors)}</span>
                            ) : (
                              <span className="tabular-nums text-[13px] text-muted">0</span>
                            )}
                          </Table.Cell>
                        </Table.Row>
                      );
                    })}
                  </Table.Body>
                </Table.Content>
              </Table.ScrollContainer>
            </Table>
          ) : (
            <EmptyMessage>{t("Nothing called yet.")}</EmptyMessage>
          )}
          <div className="flex items-center justify-between gap-2 border-t border-separator px-5 py-3 text-xs text-muted">
            <span>{t("Showing top {count} of {total} tools", { count: Math.min(8, data?.by_tool.length ?? 0), total: data?.by_tool.length ?? 0 })}</span>
            <span className="inline-flex items-center gap-1.5">
              <span className={data && data.error_rate >= 0.05 ? "size-1.5 rounded-full bg-warning" : "size-1.5 rounded-full bg-success"} aria-hidden="true" />
              {data ? `${(data.error_rate * 100).toFixed(2)}% ${t("of calls failed")}` : t("Loading…")}
            </span>
          </div>
        </SectionCard>

        <div className="flex min-w-0 flex-col gap-4">
          <SectionCard
            title={t("Calls by server")}
            hint={data ? t("share of {count} calls · last 24h", { count: num(data.requests) }) : undefined}
            actions={stats.loading && stats.data ? <Updating label={t("Refreshing…")} /> : undefined}
          >
            {data && data.by_server.length > 0 ? (
              <div className="px-5 py-3.5">
                <Ranked
                  data={data.by_server.slice(0, 8).map((row) => ({
                    label: row.server,
                    value: row.requests,
                    title: t("{count} calls · {errors} errors", { count: num(row.requests), errors: num(row.errors) }),
                  }))}
                  format={(v) => num(v)}
                />
              </div>
            ) : (
              <EmptyMessage>{t("Nothing called yet.")}</EmptyMessage>
            )}
          </SectionCard>

          <SectionCard
            title={t("Recent errors")}
            hint={
              data
                ? `${t("last 24h")} · ${num(data.errors)} ${t("total")}`
                : t("last 20")
            }
          >
            {calls.loading && !calls.data ? (
              <SkeletonTable rows={3} columns={2} />
            ) : calls.error ? (
              <p className="px-4 py-4 text-sm text-muted" role="note">
                {t("Recent errors are unavailable ({error}).", { error: String(calls.error) })}
              </p>
            ) : recentErrorGroups.length === 0 ? (
              <EmptyMessage>{t("No recent errors.")}</EmptyMessage>
            ) : (
              <ul className="m-0 flex list-none flex-col px-5 pb-2">
                {recentErrorGroups.map((row) => (
                  <li
                    key={row.key}
                    className="flex items-start gap-3 border-b border-separator py-3 last:border-b-0"
                  >
                    <span
                      aria-hidden="true"
                      className="mt-0.5 grid size-7 shrink-0 place-items-center rounded-lg bg-danger-soft text-danger"
                    >
                      <CircleAlert size={14} />
                    </span>
                    <div className="min-w-0 flex-1">
                      <div className="truncate text-[13px] font-medium text-foreground" title={`${row.server} · ${row.error}`}>
                        {row.server} · {row.error}
                      </div>
                      <div className="truncate text-xs leading-4 text-muted">
                        {when(row.lastAt)} · {row.count} {row.count === 1 ? t("fail") : t("fails")}
                      </div>
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </SectionCard>
        </div>
      </div>

      <SectionCard
        title={t("MCP calls over time")}
        hint={customActive ? `${t("last")} ${windowPreset} (${t("custom")})` : t(`${windowPreset} window`)}
        className="mb-4"
        actions={
          <>
            <ToggleButtonGroup
              selectionMode="single"
              disallowEmptySelection
              size="sm"
              selectedKeys={new Set([view])}
              onSelectionChange={(keys) => {
                const next = [...keys][0];
                if (next !== undefined) setView(String(next) as typeof view);
              }}
              aria-label={t("Chart type")}
              className="rounded-[10px] border border-separator bg-background-secondary p-1"
            >
              {(
                [
                  ["bars", t("Bars")],
                  ["line", t("Graph")],
                ] as const
              ).map(([id, label]) => (
                <ToggleButton key={id} id={id} className="rounded-[10px] px-3 text-xs">
                  {label}
                </ToggleButton>
              ))}
            </ToggleButtonGroup>
            <ToggleButtonGroup
              selectionMode="single"
              disallowEmptySelection
              size="sm"
              selectedKeys={new Set([metric])}
              onSelectionChange={(keys) => {
                const next = [...keys][0];
                if (next === undefined) return;
                const id = String(next) as Metric;
                setMetric(id);
                if (id === "all") setView("line");
              }}
              aria-label={t("Chart metric")}
              className="rounded-[10px] border border-separator bg-background-secondary p-1"
            >
              {(
                [
                  ["requests", t("Requests")],
                  ["failures", t("Errors")],
                  ["latency", t("Latency")],
                  ["all", t("All")],
                ] as const
              ).map(([id, label]) => (
                <ToggleButton key={id} id={id} className="rounded-[10px] px-3 text-xs">
                  {label}
                </ToggleButton>
              ))}
            </ToggleButtonGroup>
          </>
        }
      >
        {stats.loading && !stats.data ? (
          <SkeletonTable rows={1} columns={1} />
        ) : stats.error ? (
          <p className="px-4 py-4 text-sm text-muted" role="note">
            Analytics are unavailable right now ({stats.error}).
          </p>
        ) : metric === "all" ? (
          <MultiLine
            labels={(stats.data?.series ?? []).map((point) => {
              const at = new Date(point.from);
              return (stats.data?.bucket_seconds ?? 3600) >= 86400
                ? at.toLocaleDateString(undefined, { month: "short", day: "numeric" })
                : at.toLocaleTimeString(undefined, { hour: "2-digit", minute: "2-digit" });
            })}
            series={[
              {
                name: "Requests",
                color: "#5ea9ff",
                values: (stats.data?.series ?? []).map((point) => point.requests),
                titles: (stats.data?.series ?? []).map(
                  (point) => `${when(point.from)} · ${num(point.requests)} calls`,
                ),
              },
              {
                name: "Errors",
                color: "#f5a65b",
                values: (stats.data?.series ?? []).map((point) => point.failures),
                titles: (stats.data?.series ?? []).map(
                  (point) => `${when(point.from)} · ${num(point.failures)} errors`,
                ),
              },
            ]}
            label={t("Requests and errors over time, {window}", { window: windowPreset })}
            emptyHint={t("No MCP calls in this window yet.")}
          />
        ) : view === "line" ? (
          <Line
            data={bars}
            label={t("{metric} over time, {window}", { metric: metric === "requests" ? t("Requests") : metric === "failures" ? t("Errors") : t("Latency"), window: windowPreset })}
            emptyHint={t("No MCP calls in this window yet.")}
          />
        ) : (
          <Bars
            data={bars}
            format={
              metric === "latency"
                ? (v) => ms(v)
                : metric === "failures"
                  ? (v) => `${num(v)} errors`
                  : (v) => `${num(v)} ${t("calls")}`
            }
            emptyHint={t("No MCP calls in this window yet.")}
          />
        )}
      </SectionCard>

      <SectionCard title={t("Recent tool calls")} hint={t("last 20")} className="mb-4">
        {calls.loading && !calls.data ? (
          <SkeletonTable rows={3} columns={5} />
        ) : calls.error ? (
          <p className="px-4 py-4 text-sm text-muted" role="note">
            Recent calls are unavailable ({calls.error}).
          </p>
        ) : (calls.data?.data ?? []).length === 0 ? (
          <EmptyMessage>{t("No tool calls yet.")}</EmptyMessage>
        ) : (
          <Table>
            <Table.ScrollContainer>
              <Table.Content aria-label={t("Recent tool calls")} className="min-w-[640px]">
                <Table.Header className="bg-surface-secondary [&_th]:h-10 [&_th]:py-2 [&_th]:text-xs [&_th]:font-normal [&_th]:text-muted [&_th:first-child]:rounded-l-full [&_th:last-child]:rounded-r-full">
                  <Table.Column isRowHeader>{t("When")}</Table.Column>
                  <Table.Column>{t("Key")}</Table.Column>
                  <Table.Column>{t("Server")}</Table.Column>
                  <Table.Column>{t("Tool")}</Table.Column>
                  <Table.Column>{t("Result")}</Table.Column>
                </Table.Header>
                <Table.Body>
                  {(calls.data?.data ?? []).map((row, index) => (
                    <Table.Row key={`${row.at}-${index}`} id={`${row.at}-${index}`}>
                      <Table.Cell className="text-muted">{when(row.at)}</Table.Cell>
                      <Table.Cell className="text-muted">{row.key_name ?? "—"}</Table.Cell>
                      <Table.Cell className="font-mono text-xs text-muted">{row.server ?? "—"}</Table.Cell>
                      <Table.Cell className="font-mono text-xs text-muted">{row.tool ?? "—"}</Table.Cell>
                      <Table.Cell>
                        {row.ok ? (
                          <StatusChip tone="good">{row.latency_ms ?? 0}ms</StatusChip>
                        ) : (
                          <StatusChip tone="bad">{row.error_code ?? "error"}</StatusChip>
                        )}
                      </Table.Cell>
                    </Table.Row>
                  ))}
                </Table.Body>
              </Table.Content>
            </Table.ScrollContainer>
          </Table>
        )}
      </SectionCard>
    </>
  );
}
