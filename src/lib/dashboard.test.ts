import { describe, expect, it } from "vitest";
import { buildSeries, chartStartFor, creditRatio, durationText, projectMonthEnd, summarizeRows } from "./dashboard";
import type { UsageRow } from "../types";

function row(overrides: Partial<UsageRow> = {}): UsageRow {
  return {
    id: Math.random(),
    at: "2026-01-01T00:00:00Z",
    key_name: "test",
    model: "gpt-4o-mini",
    provider: "openai",
    status: "success",
    cost_usd: 0.1,
    total_tokens: 100,
    prompt_tokens: 50,
    completion_tokens: 50,
    cached_input_tokens: 0,
    latency_ms: 200,
    ...overrides,
  };
}

describe("buildSeries", () => {
  it("puts each row in the bucket that contains it", () => {
    const start = Date.parse("2026-01-01T00:00:00Z");
    const rows = [
      row({ id: 1, at: "2026-01-01T00:10:00Z" }),
      row({ id: 2, at: "2026-01-01T00:20:00Z" }),
      row({ id: 3, at: "2026-01-01T01:05:00Z" }),
    ];
    const series = buildSeries(rows, {
      start,
      bucketMs: 60 * 60 * 1000,
      slots: 3,
      dateLabels: false,
      metric: "requests",
      formatValue: (v) => String(v),
    });
    expect(series.map((bucket) => bucket.value)).toEqual([2, 1, 0]);
  });

  it("ignores rows outside the window instead of crashing", () => {
    const start = Date.parse("2026-01-01T00:00:00Z");
    const rows = [
      row({ at: "2025-12-31T23:59:00Z" }),
      row({ at: "2026-01-01T00:00:30Z" }),
      row({ at: "2026-01-09T00:00:00Z" }),
    ];
    const series = buildSeries(rows, {
      start,
      bucketMs: 60 * 60 * 1000,
      slots: 2,
      dateLabels: false,
      metric: "requests",
      formatValue: (v) => String(v),
    });
    expect(series.map((bucket) => bucket.value)).toEqual([1, 0]);
  });

  it("averages latency over successful rows only", () => {
    const start = Date.parse("2026-01-01T00:00:00Z");
    const rows = [
      row({ at: "2026-01-01T00:01:00Z", latency_ms: 100 }),
      row({ at: "2026-01-01T00:02:00Z", latency_ms: 300 }),
      row({ at: "2026-01-01T00:03:00Z", latency_ms: 900, status: "error" }),
    ];
    const series = buildSeries(rows, {
      start,
      bucketMs: 60 * 60 * 1000,
      slots: 1,
      dateLabels: false,
      metric: "latency",
      formatValue: (v) => String(v),
    });
    expect(series[0].value).toBe(200);
  });

  it("returns no bars for an empty page", () => {
    expect(
      buildSeries([], {
        start: 0,
        bucketMs: 1000,
        slots: 24,
        dateLabels: false,
        metric: "requests",
        formatValue: String,
      }),
    ).toEqual([]);
  });
});

describe("chartStartFor", () => {
  const HOUR = 60 * 60 * 1000;

  it("ends the window on the bucket that contains now", () => {
    // 03:47 local: the last of 24 hourly bars must be the 03:00-04:00 one.
    const now = Date.parse("2026-01-01T03:47:00Z");
    const start = chartStartFor(now, HOUR, 24);
    expect(new Date(start).toISOString()).toBe("2025-12-31T04:00:00.000Z");
    expect(start + 23 * HOUR).toBeLessThanOrEqual(now);
    expect(now).toBeLessThan(start + 24 * HOUR);
  });

  it("keeps traffic from this minute on the chart", () => {
    const now = Date.parse("2026-01-01T03:47:00Z");
    const series = buildSeries([row({ at: "2026-01-01T03:45:00Z" })], {
      start: chartStartFor(now, HOUR, 24),
      bucketMs: HOUR,
      slots: 24,
      dateLabels: false,
      metric: "requests",
      formatValue: String,
    });
    expect(series[23].value).toBe(1);
    expect(series.slice(0, 23).every((bucket) => bucket.value === 0)).toBe(true);
  });

  it("drops a row from before the window", () => {
    const now = Date.parse("2026-01-01T03:47:00Z");
    const series = buildSeries([row({ at: "2025-12-31T03:00:00Z" })], {
      start: chartStartFor(now, HOUR, 24),
      bucketMs: HOUR,
      slots: 24,
      dateLabels: false,
      metric: "requests",
      formatValue: String,
    });
    expect(series.every((bucket) => bucket.value === 0)).toBe(true);
  });
});

describe("summarizeRows", () => {
  it("counts requests, tokens and spend", () => {
    const stats = summarizeRows([
      row({ cost_usd: "0.25", total_tokens: 100 }),
      row({ cost_usd: 0.75, total_tokens: 300 }),
    ]);
    expect(stats.requests).toBe(2);
    expect(Number(stats.cost_usd)).toBeCloseTo(1);
    expect(stats.total_tokens).toBe(400);
  });

  it("computes cache hit ratio from prompt and cached tokens", () => {
    const stats = summarizeRows([
      row({ prompt_tokens: 100, cached_input_tokens: 50 }),
      row({ prompt_tokens: 100, cached_input_tokens: 0 }),
    ]);
    expect(stats.cache?.hit_ratio).toBe(0.25);
  });

  it("does not divide by zero when there are no prompt tokens", () => {
    const stats = summarizeRows([row({ prompt_tokens: 0, cached_input_tokens: 0 })]);
    expect(stats.cache?.hit_ratio).toBe(0);
  });

  it("counts fallbacks as rows with more than one attempt", () => {
    const stats = summarizeRows([row({ attempts: 1 }), row({ attempts: 3 }), row({ attempts: 2 })]);
    expect(stats.fallback_requests).toBe(2);
  });

  it("groups by model and provider", () => {
    const stats = summarizeRows([
      row({ model: "a", provider: "openai", cost_usd: 1 }),
      row({ model: "a", provider: "openai", cost_usd: 1 }),
      row({ model: "b", provider: "anthropic", cost_usd: 2 }),
    ]);
    expect(stats.by_model?.find((entry) => entry.model === "a")?.requests).toBe(2);
    expect(stats.by_provider?.anthropic).toEqual({ requests: 1, cost_usd: 2 });
  });

  it("returns zeroed percentiles for a window with no successful calls", () => {
    const stats = summarizeRows([row({ status: "error" })]);
    expect(stats.latency_ms).toEqual({ p50: 0, p95: 0, p99: 0 });
  });
});

describe("projectMonthEnd", () => {
  it("extrapolates a trailing daily rate to the month length", () => {
    const june = new Date(2026, 5, 15);
    // $30 over 10 days = $3/day, June has 30 days.
    expect(projectMonthEnd(30, 10, june)).toBeCloseTo(90);
  });

  it("refuses ranges shorter than a day or empty spend", () => {
    expect(projectMonthEnd(10, 0)).toBeNull();
    expect(projectMonthEnd(0, 30)).toBeNull();
  });
});

describe("creditRatio", () => {
  it("is null without a cap", () => {
    expect(creditRatio(5, null)).toBeNull();
    expect(creditRatio(5, "")).toBeNull();
  });

  it("clamps above 100% and below zero", () => {
    expect(creditRatio(150, 100)).toBe(1);
    expect(creditRatio(-5, 100)).toBe(0);
  });

  it("reads numeric strings from the API", () => {
    expect(creditRatio("2.5", "10")).toBeCloseTo(0.25);
  });
});

describe("durationText", () => {
  it("uses whole days, hours, then minutes", () => {
    expect(durationText(24 * 60 * 60 * 1000)).toBe("1 day");
    expect(durationText(2 * 24 * 60 * 60 * 1000)).toBe("2 days");
    expect(durationText(3 * 60 * 60 * 1000)).toBe("3 hours");
    expect(durationText(90 * 1000)).toBe("2 minutes");
  });
});
