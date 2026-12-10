import { useState } from "react";
import { api } from "../api";
import { useAsync } from "../useAsync";
import { Badge, Empty, Panel, SkeletonTable, Updating } from "../components/ui";
import { Bars, Ranked, type Bar } from "../components/chart";
import { ms, num, when } from "../format";
import type { McpCallRow, McpStats } from "../types";
import "../styles/dashboard.css";

const WINDOWS = [
  ["24h", "24h"],
  ["3d", "3d"],
  ["7d", "7d"],
  ["30d", "30d"],
] as const;

type Metric = "requests" | "failures" | "latency";

/**
 * MCP call analytics: KPIs, the calls-over-time chart, per-server and per-tool rankings,
 * and the most recent calls. Reads GET /admin/mcp/stats and /admin/mcp/calls.
 */
export function McpAnalyticsPage() {
  const [windowPreset, setWindowPreset] = useState<string>("24h");
  const [metric, setMetric] = useState<Metric>("requests");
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
      title: `${when(point.from)} · ${num(point.requests)} calls · ${num(point.failures)} errors · p95 ${ms(point.p95_latency_ms)}`,
    };
  });

  return (
    <>
      <div className="page-head page-head-titled">
        <div className="page-head-titles">
          <h1>MCP analytics</h1>
          <p className="page-sub">
            Every tool call through the gateway, bucketed over time. Probes are not recorded as
            calls, so a server nobody has called yet still shows an empty chart.
          </p>
        </div>
        <div className="segmented chart-metric" role="group" aria-label="Window">
          {WINDOWS.map(([id, label]) => (
            <button
              key={id}
              type="button"
              aria-pressed={windowPreset === id}
              className={windowPreset === id ? "is-active" : undefined}
              onClick={() => setWindowPreset(id)}
            >
              {label}
            </button>
          ))}
        </div>
      </div>

      <div className="dashboard-kpis">
        {[
          ["Calls", data ? num(data.requests) : "—"],
          ["Errors", data ? `${num(data.errors)} (${(data.error_rate * 100).toFixed(1)}%)` : "—"],
          ["p95 latency", data ? ms(data.p95_latency_ms) : "—"],
          [
            "Data",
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
        title="MCP calls over time"
        hint={`${windowPreset} window`}
        actions={
          <div className="segmented chart-metric" role="group" aria-label="Chart metric">
            {(
              [
                ["requests", "Requests"],
                ["failures", "Errors"],
                ["latency", "Latency"],
              ] as const
            ).map(([id, label]) => (
              <button
                key={id}
                type="button"
                aria-pressed={metric === id}
                className={metric === id ? "is-active" : undefined}
                onClick={() => setMetric(id)}
              >
                {label}
              </button>
            ))}
          </div>
        }
      >
        {stats.loading && !stats.data ? (
          <SkeletonTable rows={1} columns={1} />
        ) : stats.error ? (
          <p className="muted" role="note">
            Analytics are unavailable right now ({stats.error}).
          </p>
        ) : (
          <Bars
            data={bars}
            format={
              metric === "latency"
                ? (v) => ms(v)
                : metric === "failures"
                  ? (v) => `${num(v)} errors`
                  : (v) => `${num(v)} calls`
            }
            emptyHint="No MCP calls in this window yet."
          />
        )}
      </Panel>

      <Panel
        title="Calls by server"
        hint="top 8"
        actions={stats.loading && stats.data ? <Updating label="Refreshing…" /> : undefined}
      >
        {data && data.by_server.length > 0 ? (
          <Ranked
            data={data.by_server.slice(0, 8).map((row) => ({
              label: row.server,
              value: row.requests,
              title: `${num(row.requests)} calls · ${num(row.errors)} errors`,
            }))}
            format={(v) => num(v)}
          />
        ) : (
          <Empty>Nothing called yet.</Empty>
        )}
      </Panel>

      <Panel title="Top tools" hint="top 8">
        {data && data.by_tool.length > 0 ? (
          <Ranked
            data={data.by_tool.slice(0, 8).map((row) => ({
              label: row.tool,
              value: row.requests,
              title: `${num(row.requests)} calls · ${num(row.errors)} errors`,
            }))}
            format={(v) => num(v)}
          />
        ) : (
          <Empty>Nothing called yet.</Empty>
        )}
      </Panel>

      <Panel title="Recent tool calls" hint="last 20">
        {calls.loading && !calls.data ? (
          <SkeletonTable rows={3} columns={5} />
        ) : calls.error ? (
          <p className="muted" role="note">
            Recent calls are unavailable ({calls.error}).
          </p>
        ) : (calls.data?.data ?? []).length === 0 ? (
          <Empty>No tool calls yet.</Empty>
        ) : (
          <table>
            <thead>
              <tr>
                <th>When</th>
                <th>Key</th>
                <th>Server</th>
                <th>Tool</th>
                <th>Result</th>
              </tr>
            </thead>
            <tbody>
              {(calls.data?.data ?? []).map((row, index) => (
                <tr key={`${row.at}-${index}`}>
                  <td className="muted">{when(row.at)}</td>
                  <td className="muted">{row.key_name ?? "—"}</td>
                  <td className="muted mono">{row.server ?? "—"}</td>
                  <td className="muted mono">{row.tool ?? "—"}</td>
                  <td>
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
