import { translate } from "../i18n";
import type { Stats, UsageRow } from "../types";

export type ChartMetric = "requests" | "spend" | "latency";

export interface Bucket {
  label: string;
  value: number;
  title: string;
}

const DAY = 24 * 60 * 60 * 1000;

/**
 * The start of the first bar for a chart anchored on `now`.
 *
 * The newest slot has to be the bucket that *contains* now, so step back `slots - 1`
 * buckets, not `slots`: truncating to the bucket grid already lands on the current
 * bucket's start, and subtracting a full `slots` window pushes that bucket — the one the
 * operator is watching — just past the end, leaving a chart of 24 zero bars right after a
 * burst of traffic.
 */
export function chartStartFor(now: number, bucketMs: number, slots: number): number {
  return Math.floor(now / bucketMs) * bucketMs - bucketMs * (slots - 1);
}

/**
 * Buckets stored usage rows into a fixed number of bars. Kept pure and outside the
 * component so the window maths (the part that is easy to get subtly wrong) can be
 * tested without a browser.
 */
export function buildSeries(
  rows: UsageRow[],
  {
    start,
    bucketMs,
    slots,
    dateLabels,
    metric,
    formatValue,
  }: {
    start: number;
    bucketMs: number;
    slots: number;
    dateLabels: boolean;
    metric: ChartMetric;
    /** Only used for the hover title, so the chart module stays free of formatting. */
    formatValue: (value: number) => string;
  },
): Bucket[] {
  if (rows.length === 0 || slots <= 0 || bucketMs <= 0) return [];

  const buckets = Array.from({ length: slots }, () => ({
    requests: 0,
    cost: 0,
    latencySum: 0,
    latencyCount: 0,
  }));

  for (const row of rows) {
    const t = new Date(row.at).getTime();
    if (Number.isNaN(t)) continue;
    const index = Math.floor((t - start) / bucketMs);
    if (index < 0 || index >= slots) continue;
    const bucket = buckets[index];
    bucket.requests += 1;
    bucket.cost += Number(row.cost_usd ?? 0);
    const latency = Number(row.latency_ms ?? 0);
    if (row.status === "success" && Number.isFinite(latency) && latency > 0) {
      bucket.latencySum += latency;
      bucket.latencyCount += 1;
    }
  }

  return buckets.map((bucket, i) => {
    const at = new Date(start + i * bucketMs);
    const label = dateLabels
      ? at.toLocaleDateString(undefined, { month: "short", day: "numeric" })
      : at.toLocaleTimeString(undefined, { hour: "2-digit", minute: "2-digit" });
    const value =
      metric === "spend"
        ? bucket.cost
        : metric === "latency"
          ? bucket.latencyCount > 0
            ? bucket.latencySum / bucket.latencyCount
            : 0
          : bucket.requests;
    return {
      label,
      value,
      title: `${at.toLocaleString()} · ${bucket.requests} ${translate("requests")} · ${formatValue(value)}`,
    };
  });
}

/**
 * Aggregates a set of rows the way /admin/stats would. Used for custom date ranges
 * (the server window always ends "now") and for any page that only has raw rows.
 */
export function summarizeRows(rows: UsageRow[]): Stats {
  const ok = rows.filter((r) => r.status === "success");
  const prompt = rows.reduce((n, r) => n + Number(r.prompt_tokens ?? 0), 0);
  const cached = rows.reduce((n, r) => n + Number(r.cached_input_tokens ?? 0), 0);
  const latencies = ok
    .map((r) => Number(r.latency_ms ?? 0))
    .filter((n) => Number.isFinite(n) && n > 0)
    .sort((a, b) => a - b);
  const percentile = (p: number) =>
    latencies.length === 0
      ? 0
      : latencies[Math.min(latencies.length - 1, Math.ceil(p * latencies.length) - 1)];

  const group = (key: (r: UsageRow) => string | null | undefined) => {
    const map = new Map<string, { requests: number; tokens: number; cost: number }>();
    for (const r of rows) {
      const k = key(r);
      if (!k) continue;
      const row = map.get(k) ?? { requests: 0, tokens: 0, cost: 0 };
      row.requests += 1;
      row.tokens += Number(r.total_tokens ?? 0);
      row.cost += Number(r.cost_usd ?? 0);
      map.set(k, row);
    }
    return map;
  };

  const byProvider: Record<string, { requests: number; cost_usd: number }> = {};
  group((r) => r.provider).forEach((value, key) => {
    byProvider[key] = { requests: value.requests, cost_usd: value.cost };
  });

  return {
    requests: rows.length,
    cost_usd: rows.reduce((n, r) => n + Number(r.cost_usd ?? 0), 0),
    total_tokens: rows.reduce((n, r) => n + Number(r.total_tokens ?? 0), 0),
    cache: {
      prompt_tokens: prompt,
      cached_input_tokens: cached,
      hit_ratio: prompt === 0 ? 0 : cached / prompt,
      savings_usd: rows.reduce((n, r) => n + Number(r.cached_savings_usd ?? 0), 0),
    },
    latency_ms: { p50: percentile(0.5), p95: percentile(0.95), p99: percentile(0.99) },
    fallback_requests: rows.filter((r) => (r.attempts ?? 1) > 1).length,
    by_provider: byProvider,
    by_model: [...group((r) => r.model)].map(([model, value]) => ({
      model,
      requests: value.requests,
      tokens: value.tokens,
      cost_usd: value.cost,
    })),
  };
}

/**
 * Projects the current calendar month's spend from a trailing window's daily rate.
 * Returns null when the rate is not meaningful (no spend, or under a day of data).
 */
export function projectMonthEnd(costUsd: number, windowDays: number, now = new Date()): number | null {
  if (!Number.isFinite(costUsd) || costUsd <= 0 || windowDays < 1) return null;
  const dailyRate = costUsd / windowDays;
  const daysInMonth = new Date(now.getFullYear(), now.getMonth() + 1, 0).getDate();
  return dailyRate * daysInMonth;
}

/** Fraction of a credit cap already spent, clamped to [0, 1]. Null when uncapped. */
export function creditRatio(used: number | string | null | undefined, cap: number | string | null | undefined): number | null {
  if (cap === null || cap === undefined || cap === "") return null;
  const limit = Number(cap);
  const spent = Number(used ?? 0);
  if (!Number.isFinite(limit) || limit <= 0) return null;
  return Math.min(1, Math.max(0, spent / limit));
}

/** Unit words per language; this module has no hook, so read the stored choice. */
const DURATION_WORDS: Record<string, { minute: string; minutes: string; hour: string; hours: string; day: string; days: string }> = {
  en: { minute: "minute", minutes: "minutes", hour: "hour", hours: "hours", day: "day", days: "days" },
  hi: { minute: "मिनट", minutes: "मिनट", hour: "घंटा", hours: "घंटे", day: "दिन", days: "दिन" },
  zh: { minute: "分钟", minutes: "分钟", hour: "小时", hours: "小时", day: "天", days: "天" },
  ko: { minute: "분", minutes: "분", hour: "시간", hours: "시간", day: "일", days: "일" },
  ja: { minute: "分", minutes: "分", hour: "時間", hours: "時間", day: "日", days: "日" },
};

/** "6 hours", "3 days" — for chart and data-age notes. */
export function durationText(lengthMs: number): string {
  let lang = "en";
  try {
    lang = (typeof localStorage !== "undefined" && localStorage.getItem("path.admin.lang")) || "en";
  } catch {
    lang = "en";
  }
  const words = DURATION_WORDS[lang] ?? DURATION_WORDS.en;
  if (lengthMs >= DAY && lengthMs % DAY === 0) {
    const days = lengthMs / DAY;
    return `${days} ${days === 1 ? words.day : words.days}`;
  }
  if (lengthMs >= 60 * 60 * 1000 && lengthMs % (60 * 60 * 1000) === 0) {
    const hours = lengthMs / (60 * 60 * 1000);
    return `${hours} ${hours === 1 ? words.hour : words.hours}`;
  }
  const minutes = Math.max(1, Math.round(lengthMs / 60_000));
  return `${minutes} ${minutes === 1 ? words.minute : words.minutes}`;
}
