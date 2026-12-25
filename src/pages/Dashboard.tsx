import { useEffect, useId, useMemo, useRef, useState, type ReactNode } from "react";
import { Calendar, ChevronDown, RefreshCw } from "../components/icons";
import { translate, useI18n } from "../i18n";
import { Link, useNavigate, useSearch } from "@tanstack/react-router";
import { api } from "../api";
import { useAsync } from "../useAsync";
import { usePolling } from "../hooks";
import { clock, ms, num, usd } from "../format";
import { buildSeries, chartStartFor, durationText, projectMonthEnd, summarizeRows, type ChartMetric } from "../lib/dashboard";
import { dashboardHref, type DashboardSearch } from "../lib/search";
import { Button, ButtonGroup, Card, Chip, Input, Table } from "@heroui/react";
import { SkeletonTable, Updating } from "../components/ui";
import { Bars, Ranked, type Bar } from "../components/chart";
import { ErrorNote } from "../components/ErrorNote";
import type { McpServerRow, McpStats, ProviderRow, Stats, UsageRow } from "../types";


type Preset = {
  id: string;
  label: string;
  window: string;
  bucketMs: number;
  /** the wall-clock span this preset asks the server for, used to spot a clamped chart */
  spanMs: number;
  dateLabels?: boolean;
};

const HOUR = 60 * 60 * 1000;
const DAY = 24 * HOUR;
/** The chart is always 24 buckets: enough to show shape, few enough to stay readable. */
const SLOTS = 24;

const PRESETS: Preset[] = [
  { id: "24h", label: "24h", window: "24h", bucketMs: HOUR, spanMs: DAY },
  { id: "48h", label: "48h", window: "48h", bucketMs: 2 * HOUR, spanMs: 2 * DAY },
  { id: "3d", label: "3d", window: "3d", bucketMs: 3 * HOUR, spanMs: 3 * DAY },
  { id: "7d", label: "7d", window: "7d", bucketMs: 6 * HOUR, spanMs: 7 * DAY, dateLabels: true },
  { id: "30d", label: "30d", window: "30d", bucketMs: DAY, spanMs: 30 * DAY, dateLabels: true },
];

/** yyyy-mm-dd in local time, the format an <input type="date"> speaks. */
function isoDay(date: Date): string {
  const local = new Date(date.getTime() - date.getTimezoneOffset() * 60_000);
  return local.toISOString().slice(0, 10);
}

function daysBetween(from: string, to: string): number {
  const a = new Date(`${from}T00:00:00`).getTime();
  const b = new Date(`${to}T00:00:00`).getTime();
  return Math.max(1, Math.round((b - a) / DAY) + 1);
}

const RANGE_KEY = "path.admin.range";

const DAY_SHORT = new Intl.DateTimeFormat(undefined, { day: "numeric", month: "short" });
const DAY_LONG = new Intl.DateTimeFormat(undefined, { day: "numeric", month: "short", year: "numeric" });

/** "13 Nov – 20 Nov 2026" instead of the ISO pair. */
function rangeText(from: string, to: string): string {
  if (!from || !to) return translate("Custom range");
  const start = new Date(`${from}T00:00:00`);
  const end = new Date(`${to}T00:00:00`);
  if (Number.isNaN(start.getTime()) || Number.isNaN(end.getTime())) return translate("Custom range");
  return `${DAY_SHORT.format(start)} – ${DAY_LONG.format(end)}`;
}

/** "6 hours" / "24 days", for the chart's coverage note. */

/** One KPI: label, figure, then a grounded change line and context. */
function Kpi({
  label,
  value,
  delta,
  deltaTone = "good",
  sub,
}: {
  label: string;
  value: string;
  delta?: string;
  deltaTone?: "good" | "warn";
  sub?: string;
}) {
  return (
    <Card className="gap-0 rounded-xl border border-separator bg-surface p-4 shadow-none">
      <span className="text-xs text-muted">{label}</span>
      <span
        className="mt-2 break-words text-[26px] font-medium leading-none tabular-nums text-foreground"
        title={value}
      >
        {value}
      </span>
      <div className="mt-3 flex flex-col gap-0.5 text-xs leading-5">
        {delta ? (
          <span className={deltaTone === "warn" ? "text-warning" : "text-success"}>{delta}</span>
        ) : null}
        {sub ? <span className="text-muted">{sub}</span> : null}
      </div>
    </Card>
  );
}

/** The first paint: placeholders at the same rhythm as the real cards, never a row of zeros. */
function DashboardSkeleton() {
  const { t } = useI18n();
  return (
    <div className="flex flex-col gap-4" aria-busy="true" aria-live="polite">
      <p className="sr-only">{t("Loading dashboard…")}</p>
      <div className="flex flex-wrap items-center justify-between gap-3" aria-hidden="true">
        <span className="block h-6 w-44 animate-pulse rounded-md bg-default" />
        <span className="block h-8 w-64 max-w-full animate-pulse rounded-[10px] bg-default" />
      </div>
      <div
        className="grid grid-cols-[repeat(auto-fit,minmax(min(100%,196px),1fr))] gap-3"
        aria-hidden="true"
      >
        {[0, 1, 2, 3, 4].map((i) => (
          <div
            key={i}
            className="flex flex-col gap-2 rounded-2xl border border-separator bg-surface p-4"
          >
            <span className="block h-2.5 w-1/2 animate-pulse rounded-md bg-default" />
            <span className="block h-7 w-2/3 animate-pulse rounded-md bg-default" />
            <span className="block h-2.5 w-full animate-pulse rounded-md bg-default" />
            <span className="block h-2.5 w-5/6 animate-pulse rounded-md bg-default" />
          </div>
        ))}
      </div>
      <div
        className="h-60 animate-pulse rounded-2xl border border-separator bg-surface"
        aria-hidden="true"
      />
      <div className="grid gap-4 lg:grid-cols-2" aria-hidden="true">
        <div className="h-48 animate-pulse rounded-2xl border border-separator bg-surface" />
        <div className="h-48 animate-pulse rounded-2xl border border-separator bg-surface" />
      </div>
    </div>
  );
}

function PanelCard({
  title,
  hint,
  subtitle,
  badge,
  actions,
  children,
}: {
  title: string;
  hint?: string;
  subtitle?: string;
  badge?: ReactNode;
  actions?: ReactNode;
  children: ReactNode;
}) {
  const id = useId();
  const caption = subtitle ?? hint;
  return (
    <Card aria-labelledby={id} role="region" className="gap-0 overflow-hidden p-0">
      <header className="flex items-start justify-between gap-3 px-5 pb-4 pt-5">
        <div className="flex min-w-0 flex-col gap-1.5">
          <div className="flex flex-wrap items-center gap-2.5">
            <h2 id={id} className="m-0 text-[15px] font-medium leading-5  text-foreground">
              {title}
            </h2>
            {badge}
          </div>
          {caption ? <p className="m-0 text-xs leading-4 text-muted">{caption}</p> : null}
        </div>
        {actions ? <div className="flex shrink-0 items-center gap-2 pt-0.5">{actions}</div> : null}
      </header>
      <div>{children}</div>
    </Card>
  );
}

export function Dashboard() {
  const { t } = useI18n();
  const navigate = useNavigate();
  const search = useSearch({ strict: false }) as DashboardSearch;
  const rangeId = search.range ?? localStorage.getItem(RANGE_KEY) ?? "24h";
  const [metric, setMetric] = useState<ChartMetric>("requests");
  const [customOpen, setCustomOpen] = useState(false);
  const [from, setFrom] = useState<string>(() => {
    if (search.from) return search.from;
    const stored = localStorage.getItem(`${RANGE_KEY}.from`);
    if (stored) return stored;
    const d = new Date(Date.now() - 7 * DAY);
    return isoDay(d);
  });
  const [to, setTo] = useState<string>(() => search.to ?? isoDay(new Date()));
  const customPop = useRef<HTMLDivElement>(null);
  const customButton = useRef<HTMLButtonElement>(null);
  const fromInput = useRef<HTMLInputElement>(null);

  // A popover, not a panel: clicking anywhere else or pressing Escape dismisses it, the
  // same way the console's menus behave.
  useEffect(() => {
    if (!customOpen) return;
    function onPress(event: MouseEvent) {
      const target = event.target as Node;
      if (customPop.current?.contains(target) || customButton.current?.contains(target)) return;
      setCustomOpen(false);
    }
    function onKey(event: KeyboardEvent) {
      if (event.key === "Escape") {
        setCustomOpen(false);
        customButton.current?.focus();
      }
    }
    document.addEventListener("mousedown", onPress);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", onPress);
      document.removeEventListener("keydown", onKey);
    };
  }, [customOpen]);

  useEffect(() => {
    if (customOpen) fromInput.current?.focus();
  }, [customOpen]);

  const custom = rangeId === "custom";
  const preset = PRESETS.find((r) => r.id === rangeId) ?? PRESETS[0];
  const validRange = Boolean(from && to) && from <= to;
  const span = validRange ? daysBetween(from, to) : 0;
  // Stats and usage take a window, so a custom range asks for everything from its start and
  // narrows to the end date here.
  const window: string = custom ? `${span + 1}d` : preset.window;
  const bucketMs = custom
    ? Math.max(HOUR, Math.round((span * DAY) / 24 / HOUR) * HOUR)
    : preset.bucketMs;
  const dateLabels = custom ? span > 2 : Boolean(preset.dateLabels);
  const label = custom ? rangeText(from, to) : preset.label;

  function pick(next: Preset) {
    localStorage.setItem(RANGE_KEY, next.id);
    setCustomOpen(false);
    navigate({ href: dashboardHref({ range: next.id }) });
  }

  function applyCustom() {
    localStorage.setItem(RANGE_KEY, "custom");
    localStorage.setItem(`${RANGE_KEY}.from`, from);
    setCustomOpen(false);
    customButton.current?.focus();
    navigate({ href: dashboardHref({ range: t("custom"), from, to }) });
  }

  // The URL is the source of truth once the page has been visited: put the remembered
  // range into it so back/forward step through the ranges the operator actually chose.
  useEffect(() => {
    if (!search.range) {
      navigate({
        href: dashboardHref({ range: rangeId, from, to }),
        replace: true,
      });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // A link or the back button can change the dates under the open popover.
  useEffect(() => {
    if (search.from) setFrom(search.from);
    if (search.to) setTo(search.to);
  }, [search.from, search.to]);

  const stats = useAsync(
    (signal) => api<Stats>(`/admin/stats?window=${window}`, { signal }),
    [window],
    `admin:stats:${window}`,
  );
  const providers = useAsync(
    (signal) => api<ProviderRow[]>("/admin/providers", { signal }),
    [],
    "admin:providers",
  );
  const usage = useAsync(
    (signal) => api<{ data: UsageRow[] }>(`/admin/usage?window=${window}&limit=1000`, { signal }),
    [window],
    `admin:usage:${window}`,
  );

  const mcpStats = useAsync(
    () => api<McpStats>("/admin/mcp/stats?window=24h"),
    [],
    "admin:mcp:stats:24h",
  );
  const mcpServers = useAsync(
    () => api<McpServerRow[]>("/admin/mcp/servers"),
    [],
    "admin:mcp:servers",
  );

  function refreshAll() {
    stats.reload();
    providers.reload();
    usage.reload();
    mcpStats.reload();
    mcpServers.reload();
  }

  // A monitoring screen that silently shows five-minute-old numbers is worse than one
  // that says so. Poll while visible, and pause for a historical custom range.
  usePolling(refreshAll, 45_000, !custom);
  const dataAge = usage.updatedAt ?? stats.updatedAt;

  const all = usage.data?.data ?? [];
  const rows = useMemo(() => {
    if (!custom) return all;
    const start = new Date(`${from}T00:00:00`).getTime();
    const end = new Date(`${to}T00:00:00`).getTime() + DAY;
    return all.filter((r) => {
      const t = new Date(r.at).getTime();
      return t >= start && t < end;
    });
  }, [all, custom, from, to]);

  const chartStart = custom
    ? new Date(`${from}T00:00:00`).getTime()
    : chartStartFor(Date.now(), bucketMs, SLOTS);

  const buckets: Bar[] = useMemo(() => {
    if (rows.length === 0) return [];
    return buildSeries(rows, {
      start: chartStart,
      bucketMs,
      slots: SLOTS,
      dateLabels,
      metric,
      formatValue:
        metric === "spend" ? (v) => usd(v) : metric === "latency" ? (v) => ms(v) : (v) => `${num(v)} ${t("calls")}`,
    });
  }, [rows, chartStart, bucketMs, dateLabels, metric]);

  /**
   * A custom range cannot use the server aggregates: /admin/stats takes a window that ends
   * "now", so a range in the past would be wrong. Everything below is computed from the
   * rows inside the chosen days, which the panel labels as a sample.
   */
  const computed: Stats | null = useMemo(() => (custom ? summarizeRows(rows) : null), [custom, rows]);

  const view: Stats | null = custom ? computed : stats.data;
  const sampled = rows.length >= 1000;

  const byModel: Bar[] = (view?.by_model ?? [])
    .map((m) => ({
      label: m.model,
      value: Number(m.cost_usd),
      title: t("{model}: {count} requests · {tokens} tokens · {cost}", { model: m.model, count: m.requests, tokens: num(m.tokens), cost: usd(m.cost_usd) }),
    }))
    .sort((a, b) => b.value - a.value)
    .slice(0, 8);

  if (custom ? usage.loading && !usage.data : stats.loading && !stats.data) {
    return <DashboardSkeleton />;
  }
  if (custom ? usage.error : stats.error) {
    return <ErrorNote error={custom ? usage.error : stats.error} />;
  }
  if (!view) return <DashboardSkeleton />;

  const s = view;
  const failures = rows.filter((r) => r.status !== "success");
  const openCircuits = (providers.data ?? []).filter((p) => p.circuit_state === "open");

  const successRate = rows.length > 0 ? 1 - failures.length / rows.length : null;
  const successText =
    successRate === null
      ? undefined
      : `${(successRate * 100).toFixed(successRate === 1 ? 0 : 1)}% ok`;
  const successTone: "good" | "warn" | undefined =
    successRate === null ? undefined : successRate >= 0.99 ? "good" : successRate < 0.95 ? "warn" : undefined;

  const cacheRatio = Math.min(1, Math.max(0, s.cache?.hit_ratio ?? 0));
  const fallbacks = s.fallback_requests ?? 0;
  const avgCost = s.requests > 0 ? Number(s.cost_usd) / s.requests : null;
  const fallbackRate = s.requests > 0 ? fallbacks / s.requests : null;
  // Extrapolate the current daily burn to a full month, but only when the window is long
  // enough for the rate to mean something.
  const windowDays = Math.max(1, Math.round((custom ? span : preset.spanMs / DAY)));
  const projected = windowDays >= 3 ? projectMonthEnd(Number(s.cost_usd), windowDays) : null;

  // The 30d and 7d presets use one bar per day / six hours, which cannot span the whole
  // window in 24 buckets. Say so rather than letting the chart look complete.
  const coverageMs = SLOTS * bucketMs;
  const clamped = !custom && coverageMs < preset.spanMs - 60_000;
  const chartNote = clamped
    ? t(
        "Bars are {width} wide, so the chart covers the most recent {coverage} of the {window} window. The KPIs above cover all {window}.",
        { width: durationText(bucketMs), coverage: durationText(coverageMs), window: preset.label },
      )
    : null;

  const sampleNote = sampled
    ? custom
      ? "Built from the API's 1,000-row page, so these totals are a sample of the range, not an exact count. Narrow the dates for exact figures."
      : "The chart and the failure list use the API's 1,000-row page; the KPIs above come from server aggregates."
    : null;

  const metricTabs = (
    [
      ["requests", "Requests"],
      ["spend", "Spend"],
      ["latency", "Latency"],
    ] as const
  ).map(([id, text]) => (
    <Button
      key={id}
      type="button"
      size="sm"
      variant="ghost"
      className={
        metric === id
          ? "h-7 min-w-0 rounded-lg bg-surface-secondary px-3 text-xs font-medium text-accent-soft-foreground"
          : "h-7 min-w-0 rounded-lg px-3 text-xs font-normal text-muted data-[hover=true]:bg-surface-secondary data-[hover=true]:text-foreground"
      }
      aria-pressed={metric === id}
      onPress={() => setMetric(id)}
    >
      {text}
    </Button>
  ));

  const headerRange = custom
    ? rangeText(from, to)
    : rangeText(isoDay(new Date(Date.now() - preset.spanMs)), isoDay(new Date()));
  return (
    <div className="flex flex-col gap-4">
      <header className="flex flex-wrap items-start justify-between gap-3">
        <div className="flex flex-col gap-1.5">
          <h1 className="m-0 text-[28px] font-medium leading-tight  text-foreground">
            {t("Dashboard")}
          </h1>
          <p className="m-0 max-w-[74ch] text-[13px] leading-relaxed text-muted">
            {t("Live overview of gateway traffic, spend and provider health.")}{" "}
            {dataAge ? `${t("Updated")} ${clock(dataAge)}` : t("Loading…")}
          </p>
        </div>
        <div className="ml-auto flex flex-wrap items-center gap-2">
          <ButtonGroup
            aria-label={t("Time range")}
            className="flex h-9 items-center gap-0.5 rounded-[10px] border border-separator bg-surface p-1"
          >
            {PRESETS.map((r) => (
              <Button
                key={r.id}
                type="button"
                size="sm"
                variant={!custom && r.id === rangeId ? "primary" : "ghost"}
                className={
                  !custom && r.id === rangeId
                    ? "h-7 min-w-0 rounded-lg bg-accent px-3 text-xs font-medium text-accent-foreground"
                    : "h-7 min-w-0 rounded-lg px-3 text-xs font-normal text-muted data-[hover=true]:bg-default data-[hover=true]:text-foreground"
                }
                onPress={() => pick(r)}
                aria-pressed={!custom && r.id === rangeId}
              >
                {r.label}
              </Button>
            ))}
          </ButtonGroup>
          <div className="relative">
            <Button
              ref={customButton}
              type="button"
              size="sm"
              variant="secondary"
              className="h-9 gap-2 rounded-[10px] border border-separator bg-surface px-3.5 text-[13px] font-normal text-foreground"
              onPress={() => setCustomOpen((open) => !open)}
              aria-expanded={customOpen}
              aria-controls="custom-range"
              aria-haspopup="dialog"
            >
              <Calendar size={16} className="text-accent-soft-foreground" />
              {headerRange}
              <ChevronDown size={14} className="text-muted" />
            </Button>
            {customOpen ? (
              <div
                className="absolute right-0 top-[calc(100%+8px)] z-40 flex w-[272px] max-w-[calc(100vw-32px)] flex-col gap-3 rounded-2xl border border-separator bg-overlay p-3.5 text-overlay-foreground shadow-overlay"
                id="custom-range"
                role="group"
                aria-label={t("Custom date range")}
                ref={customPop}
              >
                <label className="flex flex-col gap-1.5">
                  <span className="text-xs   text-muted">{t("From")}</span>
                  <Input
                    ref={fromInput}
                    type="date"
                    variant="secondary"
                    value={from}
                    max={to || undefined}
                    onChange={(e) => setFrom(e.target.value)}
                    className="h-9 w-full rounded-xl text-[13px] tabular-nums"
                  />
                </label>
                <label className="flex flex-col gap-1.5">
                  <span className="text-xs   text-muted">{t("To")}</span>
                  <Input
                    type="date"
                    variant="secondary"
                    value={to}
                    min={from || undefined}
                    max={isoDay(new Date())}
                    onChange={(e) => setTo(e.target.value)}
                    className="h-9 w-full rounded-xl text-[13px] tabular-nums"
                  />
                </label>
                <div className="flex items-center justify-between gap-2 border-t border-separator pt-2.5">
                  <span className="inline-flex h-7 flex-1 items-center justify-center whitespace-nowrap rounded-[10px] border border-separator bg-default px-2.5 text-xs text-muted" aria-live="polite">
                    {validRange ? durationText(span * DAY) : t("Pick both dates")}
                  </span>
                  <Button type="button" size="sm" onPress={applyCustom} isDisabled={!validRange} className="h-8 px-3.5 text-[13px]">
                    {t("Apply")}
                  </Button>
                </div>
              </div>
            ) : null}
          </div>
          <Button
            isIconOnly
            type="button"
            size="sm"
            variant="secondary"
            className="size-9 rounded-[10px] border border-separator bg-surface"
            aria-label={t("Refresh")}
            onPress={refreshAll}
            isDisabled={stats.loading || usage.loading}
          >
            <RefreshCw size={16} aria-hidden="true" />
          </Button>
        </div>
      </header>

      <div className="grid grid-cols-[repeat(auto-fit,minmax(min(100%,172px),1fr))] gap-3">
        <Kpi
          label={t("Requests")}
          value={num(s.requests)}
          delta={successText}
          deltaTone={successTone === "warn" ? "warn" : "good"}
          sub={`${num(s.total_tokens)} tokens`}
        />
        <Kpi
          label={t("Spend")}
          value={usd(s.cost_usd)}
          delta={avgCost !== null ? `${usd(avgCost)} ${t("avg per request")}` : undefined}
          sub={projected !== null ? `~${usd(projected)} / month` : t("trailing-rate estimate")}
        />
        <Kpi
          label={t("Cache")}
          value={`${Math.round(cacheRatio * 100)}%`}
          delta={`${usd(s.cache?.savings_usd)} ${t("saved")}`}
          sub={`${t("hit rate")} · ${num(s.cache?.cached_input_tokens)} ${t("cached tokens")}`}
        />
        <Kpi
          label={t("Latency p95")}
          value={`${ms(s.latency_ms?.p95)}`}
          delta={`p50 ${ms(s.latency_ms?.p50)}`}
          sub={`p99 ${ms(s.latency_ms?.p99)}`}
        />
        {mcpStats.data ? (
          <Kpi
            label={t("MCP calls")}
            value={num(mcpStats.data.requests)}
            delta={`${num(mcpStats.data.errors)} ${t("errors")}`}
            deltaTone={mcpStats.data.errors > 0 ? "warn" : "good"}
            sub={`p95 ${ms(mcpStats.data.p95_latency_ms)} · ${num((mcpServers.data ?? []).filter((row) => row.enabled).length)} ${t("servers enabled")}`}
          />
        ) : null}
        <Kpi
          label={t("Fallbacks")}
          value={num(fallbacks)}
          delta={fallbackRate !== null ? `${(fallbackRate * 100).toFixed(1)}% ${t("of calls")}` : t("No calls in this window")}
          deltaTone="warn"
          sub={fallbacks === 0 ? t("Every call used its primary route") : t("served by a backup route")}
        />
      </div>

      {sampleNote ? (
        <p className="m-0 rounded-xl border border-separator bg-surface px-3 py-2 text-[13px] leading-relaxed text-muted">
          {sampleNote}
        </p>
      ) : null}

      <div className="grid gap-4 lg:grid-cols-[minmax(0,2fr)_minmax(0,1fr)]">
        <PanelCard
          title={metric === "spend" ? t("Spend over time") : metric === "latency" ? t("Latency over time") : t("Requests over time")}
          subtitle={
            usage.loading && !usage.data
              ? "loading"
              : `${custom ? label : t("Last {label}", { label })} · ${SLOTS} ${t("hourly buckets")} · ${num(s.requests)} total`
          }
          actions={
            <>
              {usage.loading && usage.data ? <Updating label={t("Refreshing…")} /> : null}
              <ButtonGroup
                aria-label={t("Chart metric")}
                size="sm"
                className="flex h-9 items-center gap-0.5 rounded-[10px] border border-separator bg-surface p-1"
              >
                {metricTabs}
              </ButtonGroup>
            </>
          }
        >
          {usage.error ? (
            <ErrorNote error={usage.error} />
          ) : usage.loading && !usage.data ? (
            <SkeletonTable rows={4} columns={6} />
          ) : (
            <Bars
              height={272}
              data={buckets}
              format={
                metric === "spend"
                  ? (v) => usd(v)
                  : metric === "latency"
                    ? (v) => ms(v)
                    : (v) => `${num(v)} ${t("calls")}`
              }
              axisFormat={
                metric === "spend"
                  ? (v) => usd(v)
                  : metric === "latency"
                    ? (v) => ms(v)
                    : (v) => num(v)
              }
              label={t("{metric} over time, {window}", { metric: metric === "spend" ? t("Spend") : metric === "latency" ? t("Latency") : t("Requests"), window: label })}
              note={chartNote}
              hideFooter
              emptyHint={custom ? t("No requests recorded in this range yet.") : t("No requests recorded in this {window} window yet.", { window: label })}
            />
          )}
        </PanelCard>
        <PanelCard
          title={t("Provider health")}
          subtitle={
            providers.data
              ? `${providers.data.length} ${t("providers")} · ${(s.by_model ?? []).length} ${t("models")}`
              : t("Circuit")
          }
          actions={
            <Link to="/providers" className="text-xs font-medium text-accent-soft-foreground hover:underline">
              {t("View all")}
            </Link>
          }
        >
          {providers.loading && !providers.data ? (
            <SkeletonTable rows={3} columns={3} />
          ) : providers.error ? (
            <ErrorNote error={providers.error} />
          ) : (providers.data ?? []).length === 0 ? (
            <p className="m-0 px-4 py-4 text-sm text-muted">{t("No providers configured.")}</p>
          ) : (
            <div className="flex flex-col px-3 py-1.5">
              {(providers.data ?? []).map((p) => {
                const dot = p.circuit_state === "open" ? "bg-danger" : p.circuit_state === "half_open" ? "bg-warning" : "bg-success";
                const text = p.circuit_state === "open" ? "text-danger-soft-foreground" : p.circuit_state === "half_open" ? "text-warning-soft-foreground" : "text-success-soft-foreground";
                const label = p.circuit_state === "closed" ? t("Healthy") : p.circuit_state === "half_open" ? t("Degraded") : t("Open");
                return (
                  <div key={p.id} className="flex h-12 items-center gap-3 border-b border-separator px-2 last:border-b-0">
                    <span className="flex min-w-0 flex-1 flex-col">
                      <strong className="truncate text-[13px] font-medium leading-5 text-foreground">
                        {p.display_name || p.slug}
                      </strong>
                      <small className="truncate text-xs leading-4 text-muted">
                        {num(s.by_provider?.[p.slug]?.requests ?? 0)} {t("requests")} · {usd(s.by_provider?.[p.slug]?.cost_usd ?? 0)}
                      </small>
                    </span>
                    <span className={`flex shrink-0 items-center gap-2 text-xs ${text}`}>
                      <span className={`size-1.5 rounded-full ${dot}`} aria-hidden="true" />
                      {label}
                    </span>
                  </div>
                );
              })}
            </div>
          )}
          {openCircuits.length > 0 ? (
            <p className="m-0 border-t border-separator px-4 py-2.5 text-[13px] text-warning">
              {openCircuits.length} {t("provider(s) parked — fallback is carrying their traffic.")}
            </p>
          ) : null}
        </PanelCard>
      </div>

      <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_minmax(0,2fr)]">
        <PanelCard title={t("Spend by model")} subtitle={`${t("top")} 8 · ${custom ? label : t("Last {label}", { label })}`}>
          <Ranked data={byModel} format={(v) => usd(v)} />
        </PanelCard>
        <PanelCard
          title={t("Recent failures")}
          badge={
            <Chip color="danger" variant="soft" size="sm">
              {usage.loading && !usage.data ? "loading" : `${num(failures.length)} in ${label}`}
            </Chip>
          }
          subtitle={t("Requests that exhausted every retry and fallback")}
          actions={
            <Link to="/audit" className="text-xs font-medium text-accent-soft-foreground hover:underline">
              {t("View logs")}
            </Link>
          }
        >
          {usage.loading && !usage.data ? (
            <SkeletonTable rows={4} columns={5} />
          ) : failures.length === 0 ? (
            <p className="m-0 px-4 py-4 text-sm text-muted">{t("No failed calls in this window.")}</p>
          ) : (
            <div className="px-4 pb-4">
            <Table className="rounded-xl">
              <Table.ScrollContainer>
                <Table.Content aria-label={t("Recent failures")} className="min-w-[560px]">
                  <Table.Header className="rounded-[10px] bg-surface-secondary [&_th:first-child]:rounded-l-full [&_th:last-child]:rounded-r-full">
                    <Table.Column isRowHeader id="model">{t("Model")}</Table.Column>
                    <Table.Column id="status">{t("Status")}</Table.Column>
                    <Table.Column id="error">{t("Error")}</Table.Column>
                    <Table.Column id="time">{t("Time")}</Table.Column>
                    <Table.Column id="request-id">{t("Request ID")}</Table.Column>
                  </Table.Header>
                  <Table.Body>
                    {failures.slice(0, 10).map((row) => (
                      <Table.Row key={row.id} id={row.id}>
                        <Table.Cell>
                          <span className="block max-w-[150px] truncate font-medium" title={row.model ?? ""}>
                            {row.model}
                          </span>
                        </Table.Cell>
                        <Table.Cell>
                          <Chip color="danger" variant="soft" size="sm">
                            {row.status}
                          </Chip>
                        </Table.Cell>
                        <Table.Cell>
                          <span className="block max-w-[210px] truncate text-muted" title={row.error_message ?? ""}>
                            {row.error_message ?? row.error_code ?? "—"}
                          </span>
                        </Table.Cell>
                        <Table.Cell className="whitespace-nowrap tabular-nums text-muted">
                          {new Date(row.at).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit", second: "2-digit" })}
                        </Table.Cell>
                        <Table.Cell className="max-w-[150px] truncate font-mono text-xs text-muted">
                          {row.request_id ?? row.upstream_request_id ?? "—"}
                        </Table.Cell>
                      </Table.Row>
                    ))}
                  </Table.Body>
                </Table.Content>
              </Table.ScrollContainer>
            </Table>
            </div>
          )}
        </PanelCard>
      </div>
    </div>
  );
}
