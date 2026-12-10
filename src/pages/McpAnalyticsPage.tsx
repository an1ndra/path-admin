import { useState } from "react";
import { RefreshCw } from "lucide-react";
import { api } from "../api";
import { useAsync } from "../useAsync";
import { Badge, Empty, Panel, SkeletonTable, Updating } from "../components/ui";
import { Bars, Line, MultiLine, Ranked, type Bar } from "../components/chart";
import { clock, ms, num, when } from "../format";
import { useI18n } from "../i18n";
import type { McpCallRow, McpStats } from "../types";
import "../styles/dashboard.css";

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

  return (
    <>
      <div className="page-head page-head-titled">
        <div className="page-head-titles">
          <h1>{t("MCP analytics")}</h1>
          <p className="page-sub">
            {t(
              "Every tool call through the gateway, bucketed over time. Probes are not recorded as calls, so a server nobody has called yet still shows an empty chart.",
            )}
          </p>
        </div>
        <div className="dashboard-controls">
          <span
            className={
              stats.updatedAt && Date.now() - stats.updatedAt < 120_000
                ? "data-age"
                : "data-age is-stale"
            }
            title={t("Last successful load: {when}", { when: stats.updatedAt ? new Date(stats.updatedAt).toLocaleString() : t("never") })}
            aria-live="polite"
          >
            <span className="dot-live" aria-hidden="true" />
            {stats.updatedAt ? `${t("as of")} ${clock(stats.updatedAt)}` : t("Loading…")}
          </span>
          <button
            type="button"
            className="ghost small refresh-btn"
            onClick={() => stats.reload()}
            disabled={stats.loading}
          >
            <RefreshCw size={14} aria-hidden="true" style={{ verticalAlign: "-2px", marginRight: 5 }} />
            {t("Refresh")}
          </button>
          <div className="range-wrap">
            <div className="range dashboard-range" role="group" aria-label={t("Time range")}>
              {WINDOWS.map(([id, label]) => (
                <button
                  key={id}
                  type="button"
                  className={!customActive && windowPreset === id ? "on" : ""}
                  aria-pressed={!customActive && windowPreset === id}
                  title={t("Last {label}", { label })}
                  onClick={() => {
                    setCustomActive(false);
                    setCustomOpen(false);
                    setWindowPreset(id);
                  }}
                >
                  {label}
                </button>
              ))}
              <button
                type="button"
                className={customActive ? "on" : ""}
                aria-pressed={customActive}
                aria-expanded={customOpen}
                aria-controls="mcp-custom-range"
                aria-haspopup="dialog"
                title={t("Choose a date range")}
                onClick={() => setCustomOpen((open) => !open)}
              >
                {t("Custom")}
              </button>
            </div>
            {customOpen ? (
              <div
                className="custom-pop dashboard-pop"
                id="mcp-custom-range"
                role="group"
                aria-label={t("Custom date range")}
              >
                <label className="range-field">
                  <span>{t("From")}</span>
                  <input type="date" value={from} max={to} onChange={(e) => setFrom(e.target.value)} />
                </label>
                <label className="range-field">
                  <span>{t("To")}</span>
                  <input type="date" value={to} min={from} onChange={(e) => setTo(e.target.value)} />
                </label>
                <button
                  type="button"
                  className="primary small"
                  disabled={!from || !to || from > to}
                  onClick={() => {
                    const span =
                      Math.round((new Date(`${to}T00:00:00`).getTime() - new Date(`${from}T00:00:00`).getTime()) / DAY_MS) + 1;
                    setCustomActive(true);
                    setCustomOpen(false);
                    setWindowPreset(`${Math.max(1, span)}d`);
                  }}
                >
                  {t("Apply")}
                </button>
                <span className="muted" style={{ fontSize: 11 }}>
                  {t("Counts the last N days ending now.")}
                </span>
              </div>
            ) : null}
          </div>
        </div>
      </div>

      <div className="dashboard-kpis">
        {[
          [t("Calls"), data ? num(data.requests) : "—"],
          [t("Errors"), data ? `${num(data.errors)} (${(data.error_rate * 100).toFixed(1)}%)` : "—"],
          [t("p95 latency"), data ? ms(data.p95_latency_ms) : "—"],
          [
            t("Data"),
            data
              ? `${num(Math.round((data.request_bytes + data.response_bytes) / 1024))} KiB`
              : "—",
          ],
        ].map(([label, value]) => (
          <div className="dashboard-kpi" key={label}>
            <div className="dashboard-kpi-head">
              <span className="dashboard-kpi-label">{label}</span>
            </div>
            <span className="dashboard-kpi-value">{value}</span>
          </div>
        ))}
      </div>

      <Panel
        title={t("MCP calls over time")}
        hint={customActive ? `${t("last")} ${windowPreset} (${t("custom")})` : t(`${windowPreset} window`)}
        actions={
          <>
            <div className="segmented chart-metric" role="group" aria-label={t("Chart type")}>
              {(
                [
                  ["bars", t("Bars")],
                  ["line", t("Graph")],
                ] as const
              ).map(([id, label]) => (
                <button
                  key={id}
                  type="button"
                  aria-pressed={view === id}
                  className={view === id ? "on" : undefined}
                  onClick={() => setView(id)}
                >
                  {label}
                </button>
              ))}
            </div>
            <div className="segmented chart-metric" role="group" aria-label={t("Chart metric")}>
            {(
              [
                ["requests", t("Requests")],
                ["failures", t("Errors")],
                ["latency", t("Latency")],
                ["all", t("All")],
              ] as const
            ).map(([id, label]) => (
              <button
                key={id}
                type="button"
                aria-pressed={metric === id}
                className={metric === id ? "on" : undefined}
                onClick={() => {
                  setMetric(id);
                  if (id === "all") setView("line");
                }}
              >
                {label}
              </button>
            ))}
            </div>
          </>
        }
      >
        {stats.loading && !stats.data ? (
          <SkeletonTable rows={1} columns={1} />
        ) : stats.error ? (
          <p className="muted" role="note">
            Analytics are unavailable right now ({stats.error}).
          </p>
        ) : (
          metric === "all" ? (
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
          )
        )}
      </Panel>

      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(320px, 1fr))", gap: 16 }}>
      <Panel
        title={t("Calls by server")}
        hint={`${t("top")} 8`}
        actions={stats.loading && stats.data ? <Updating label={t("Refreshing…")} /> : undefined}
      >
        {data && data.by_server.length > 0 ? (
          <Ranked
            data={data.by_server.slice(0, 8).map((row) => ({
              label: row.server,
              value: row.requests,
              title: t("{count} calls · {errors} errors", { count: num(row.requests), errors: num(row.errors) }),
            }))}
            format={(v) => num(v)}
          />
        ) : (
          <Empty>{t("Nothing called yet.")}</Empty>
        )}
      </Panel>

      <Panel title={t("Top tools")} hint={`${t("top")} 8`}>
        {data && data.by_tool.length > 0 ? (
          <Ranked
            data={data.by_tool.slice(0, 8).map((row) => ({
              label: row.tool,
              value: row.requests,
              title: t("{count} calls · {errors} errors", { count: num(row.requests), errors: num(row.errors) }),
            }))}
            format={(v) => num(v)}
          />
        ) : (
          <Empty>{t("Nothing called yet.")}</Empty>
        )}
      </Panel>

      </div>

      <Panel title={t("Recent tool calls")} hint={t("last 20")}>
        {calls.loading && !calls.data ? (
          <SkeletonTable rows={3} columns={5} />
        ) : calls.error ? (
          <p className="muted" role="note">
            Recent calls are unavailable ({calls.error}).
          </p>
        ) : (calls.data?.data ?? []).length === 0 ? (
          <Empty>{t("No tool calls yet.")}</Empty>
        ) : (
          <table className="rc-table">
            <thead>
              <tr>
                <th>{t("When")}</th>
                <th className="page-col-mid">{t("Key")}</th>
                <th>{t("Server")}</th>
                <th>{t("Tool")}</th>
                <th>{t("Result")}</th>
              </tr>
            </thead>
            <tbody>
              {(calls.data?.data ?? []).map((row, index) => (
                <tr key={`${row.at}-${index}`}>
                  <td className="muted" data-label={t("When")}>{when(row.at)}</td>
                  <td className="muted page-col-mid" data-label={t("Key")}>{row.key_name ?? "—"}</td>
                  <td className="muted mono" data-label={t("Server")}>{row.server ?? "—"}</td>
                  <td className="muted mono" data-label={t("Tool")}>{row.tool ?? "—"}</td>
                  <td data-label={t("Result")}>
                    {row.ok ? (
                      <Badge tone="good">{row.latency_ms ?? 0}ms</Badge>
                    ) : (
                      <Badge tone="bad">{row.error_code ?? "error"}</Badge>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </Panel>
    </>
  );
}
