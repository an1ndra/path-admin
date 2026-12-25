import { cn } from "@heroui/react";
import { useI18n } from "../i18n";
/**
 * Three tiny dependency-free charts (vertical bars, a sparkline and a ranked list).
 * Everything is CSS boxes and text: no SVG, no chart library, no layout thrash.
 */

export interface Bar {
  label: string;
  value: number;
  /** shown on hover, e.g. "3 requests · $0.0006" */
  title?: string;
}

const NUMBER = new Intl.NumberFormat(undefined, { maximumFractionDigits: 0 });

/** 1, 2 or 5 × a power of ten, so axis ticks read as round numbers. */
function niceStep(raw: number): number {
  if (!Number.isFinite(raw) || raw <= 0) return 1;
  const magnitude = 10 ** Math.floor(Math.log10(raw));
  const normal = raw / magnitude;
  const mult = normal <= 1 ? 1 : normal <= 2 ? 2 : normal <= 5 ? 5 : 10;
  return mult * magnitude;
}

/**
 * Ticks for a count axis: integers near zero, 3-4 round steps above, always anchored
 * at zero so the bar heights are read against a real baseline.
 */
function axisTicks(max: number): number[] {
  if (max <= 1) return [0, 1];
  if (max <= 4) return Array.from({ length: Math.ceil(max) + 1 }, (_, i) => i);
  const step = niceStep(max / 3);
  const top = Math.ceil(max / step) * step;
  const ticks: number[] = [];
  for (let v = 0; v <= top + step / 2; v += step) ticks.push(Math.round(v * 1e6) / 1e6);
  return ticks;
}

/** Five label slots at most: start, quarters, end. */
function xTickIndices(count: number): number[] {
  if (count <= 1) return [0];
  const last = count - 1;
  return [...new Set([0, Math.round(last / 4), Math.round(last / 2), Math.round((last * 3) / 4), last])];
}

export function Bars({
  data,
  height = 220,
  format,
  axisFormat,
  label,
  note,
  emptyHint,
  hideFooter = false,
}: {
  data: Bar[];
  height?: number;
  /** formats a value in the footnote, e.g. "12 req" */
  format: (value: number) => string;
  /** formats a y-axis tick; defaults to a plain number */
  axisFormat?: (value: number) => string;
  /** accessible name for the whole plot */
  label?: string;
  /** a caveat rendered under the plot, e.g. "the window is sampled" */
  note?: string | null;
  emptyHint?: string;
  hideFooter?: boolean;
}) {
  const { t } = useI18n();
  const tickLabel = axisFormat ?? ((value: number) => NUMBER.format(value));

  if (data.length === 0) {
    return (
      <div className="px-5 pb-4 pt-4">
        <div className="flex min-w-0 gap-2.5" style={{ height }}>
          <div className="relative flex min-w-0 flex-1 items-center justify-center">
            <div className="pointer-events-none absolute inset-0" aria-hidden="true">
              <span
                className="absolute inset-x-0 border-t border-solid border-border"
                style={{ bottom: 0 }}
              />
            </div>
            <p className="relative m-0 text-center text-[13px] text-muted">
              {emptyHint ?? t("No traffic in this window.")}
            </p>
          </div>
        </div>
      </div>
    );
  }

  const peak = data.reduce((a, b) => (b.value > a.value ? b : a), data[0]);
  const max = Math.max(...data.map((d) => d.value), 1);
  const ticks = axisTicks(max);
  const top = ticks[ticks.length - 1];
  const indices = xTickIndices(data.length);
  const lastActive = data.reduce((last, d, i) => (d.value > 0 ? i : last), -1);

  return (
    <div className="px-5 pb-4 pt-4">
      <div className="flex min-w-0 gap-2.5" style={{ height }}>
        <div className="relative w-[38px] flex-none" aria-hidden="true">
          {ticks.map((tick) => (
            <span
              key={tick}
              className="absolute right-0 translate-y-1/2 whitespace-nowrap font-mono text-xs leading-none tabular-nums text-muted"
              style={{ bottom: `${(tick / top) * 100}%` }}
            >
              {tickLabel(tick)}
            </span>
          ))}
        </div>
        <div className="relative min-w-0 flex-1">
          <div className="pointer-events-none absolute inset-0" aria-hidden="true">
            {ticks.map((tick) => (
              <span
                key={tick}
                className={cn(
                  "absolute inset-x-0 border-t",
                  tick === 0 ? "border-solid border-border" : "border-dashed border-separator",
                )}
                style={{ bottom: `${(tick / top) * 100}%` }}
              />
            ))}
          </div>
          <div
            className="relative flex h-full items-end gap-1"
            role="img"
            aria-label={
              label
                ? t("{label}: peak {value} in {at}", { label, value: format(peak.value), at: peak.label })
                : t("Bar chart, peak {value} in {at}", { value: format(peak.value), at: peak.label })
            }
          >
            {data.map((d, i) => {
              // The peak bar gets the accent so the highest bucket is findable without
              // reading every tooltip.
              return (
                <div
                  key={i}
                  className="group relative flex h-full min-w-0.5 flex-1 items-end justify-center rounded-t-sm hover:bg-foreground/5"
                  title={d.title ?? `${d.label}: ${format(d.value)}`}
                >
                  <div
                    className={cn(
                      "w-full rounded-t-[2px] transition-colors",
                      i === lastActive ? "bg-brass" : "bg-foreground/20 group-hover:bg-foreground/35",
                    )}
                    style={{
                      height: d.value > 0 ? `${Math.max(2, (d.value / max) * 100)}%` : 0,
                      minHeight: d.value > 0 ? 3 : 0,
                    }}
                  />
                </div>
              );
            })}
          </div>
        </div>
      </div>

      <div className="relative ml-12 mt-2 h-4" aria-hidden="true">
        {indices.map((idx) => {
          const position = data.length === 1 ? 50 : ((idx + 0.5) / data.length) * 100;
          const edge =
            idx === 0 ? "translate-x-0" : idx === data.length - 1 ? "-translate-x-full" : "-translate-x-1/2";
          return (
            <span
              key={idx}
              className={cn(
                "absolute top-0 whitespace-nowrap font-mono text-xs tabular-nums text-muted",
                edge,
              )}
              style={{ left: `${position}%` }}
            >
              {data[idx].label}
            </span>
          );
        })}
      </div>

      {!hideFooter ? (
        <div className="mt-2.5 flex justify-between gap-3 border-t border-separator pt-2.5 text-xs text-muted">
          <span>
            <b className="font-medium text-foreground">{t("Peak")}</b> {format(peak.value)} {t("at")}{" "}
            {peak.label}
          </span>
          <span>
            {data.length} {t("buckets")}
          </span>
        </div>
      ) : null}

      {note ? (
        <p className="mb-0 mt-2.5 rounded-md border border-dashed border-border p-2.5 text-xs leading-relaxed text-muted">
          {note}
        </p>
      ) : null}
    </div>
  );
}

/** A small trend line for a KPI card. */
export function Spark({
  values,
  height = 30,
  tone = "accent",
}: {
  values: number[];
  height?: number;
  tone?: "accent" | "success" | "warning";
}) {
  if (values.length === 0) return null;
  const width = 64;
  const max = Math.max(...values);
  const min = Math.min(...values);
  const span = max - min || 1;
  const points = values
    .map((value, i) => {
      const x = values.length === 1 ? width / 2 : (i / (values.length - 1)) * width;
      const y = height - 3 - ((value - min) / span) * (height - 6);
      return `${x.toFixed(1)},${y.toFixed(1)}`;
    })
    .join(" ");
  return (
    <svg
      width={width}
      height={height}
      viewBox={`0 0 ${width} ${height}`}
      fill="none"
      aria-hidden="true"
      className={cn(
        "mt-0.5 shrink-0 overflow-visible",
        tone === "success" ? "text-success" : tone === "warning" ? "text-warning" : "text-accent",
      )}
    >
      <polyline
        points={points}
        stroke="currentColor"
        strokeWidth="1.75"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

/** Horizontal bars for a ranked list, e.g. spend per model. */
export function Ranked({
  data,
  format,
}: {
  data: Bar[];
  format: (value: number) => string;
}) {
  const { t } = useI18n();
  if (data.length === 0) {
    return <p className="m-0 p-4 text-sm text-muted">{t("Nothing to rank yet.")}</p>;
  }
  const peak = Math.max(...data.map((d) => d.value));
  const max = peak > 0 ? peak : 1;

  return (
    <div className="flex flex-col gap-3 px-5 pb-5 pt-0.5">
      {data.map((d) => (
        <div key={d.label} title={d.title}>
          <div className="flex items-baseline justify-between gap-3 text-[13px] leading-5">
            <span className="truncate text-foreground">{d.label}</span>
            <span className="whitespace-nowrap tabular-nums text-foreground">{format(d.value)}</span>
          </div>
          <span className="mt-1.5 block h-1.5 overflow-hidden rounded-full bg-default-soft">
            <span
              className="block h-full min-w-0.5 rounded-full bg-accent"
              style={{ width: `${(d.value / max) * 100}%` }}
            />
          </span>
        </div>
      ))}
    </div>
  );
}

/**
 * A line/area graph of the same bucketed series the bar chart shows. SVG with a stretched
 * viewBox so it fills the panel at any width; the stroke is kept at a constant weight and
 * each point carries its own hover title.
 */
export function Line({
  data,
  height = 220,
  label,
  emptyHint,
}: {
  data: Bar[];
  height?: number;
  /** accessible name for the whole plot */
  label?: string;
  emptyHint?: string;
}) {
  const { t } = useI18n();
  if (data.length === 0) {
    return (
      <div className="px-5 pb-4 pt-4">
        <div className="flex min-w-0 gap-2.5" style={{ height }}>
          <div className="relative flex min-w-0 flex-1 items-center justify-center">
            <div className="pointer-events-none absolute inset-0" aria-hidden="true">
              <span
                className="absolute inset-x-0 border-t border-solid border-border"
                style={{ bottom: 0 }}
              />
            </div>
            <p className="relative m-0 text-center text-[13px] text-muted">
              {emptyHint ?? t("No traffic in this window.")}
            </p>
          </div>
        </div>
      </div>
    );
  }

  const peak = Math.max(...data.map((d) => d.value));
  const peakIndex = data.findIndex((d) => d.value === peak);
  const ticks = axisTicks(peak);
  const top = Math.max(1, ticks[ticks.length - 1]);
  const width = 100;
  const point = (i: number, value: number) => ({
    x: data.length === 1 ? width / 2 : (i / (data.length - 1)) * width,
    y: 100 - (value / top) * 100,
  });
  const points = data.map((d, i) => point(i, d.value));
  const line = points.map((p) => `${p.x.toFixed(2)},${p.y.toFixed(2)}`).join(" ");
  const area = `0,100 ${line} ${width},100`;
  const last = points[points.length - 1];

  return (
    <div className="px-5 pb-4 pt-4">
      <div className="flex min-w-0 gap-2.5" style={{ height }}>
        <div className="relative w-[38px] flex-none" aria-hidden="true">
          {ticks.map((tick) => (
            <span
              key={tick}
              className="absolute right-0 translate-y-1/2 whitespace-nowrap font-mono text-xs leading-none tabular-nums text-muted"
              style={{ bottom: `${(tick / top) * 100}%` }}
            >
              {NUMBER.format(tick)}
            </span>
          ))}
        </div>
        <div className="relative min-w-0 flex-1" role="img" aria-label={label}>
          <div className="pointer-events-none absolute inset-0" aria-hidden="true">
            {ticks.map((tick) => (
              <span
                key={tick}
                className={cn(
                  "absolute inset-x-0 border-t",
                  tick === 0 ? "border-solid border-border" : "border-dashed border-separator",
                )}
                style={{ bottom: `${(tick / top) * 100}%` }}
              />
            ))}
          </div>
          <svg
            viewBox={`0 0 ${width} 100`}
            preserveAspectRatio="none"
            width="100%"
            height="100%"
            aria-hidden="true"
            focusable="false"
            style={{ display: "block" }}
          >
            <polygon points={area} className="fill-accent/15" />
            <polyline
              points={line}
              fill="none"
              className="stroke-accent"
              strokeWidth="2"
              vectorEffect="non-scaling-stroke"
              strokeLinejoin="round"
              strokeLinecap="round"
            />
            {points.map((p, i) =>
              data[i].title ? (
                <circle key={i} cx={p.x} cy={p.y} r="1.1" className="fill-accent">
                  <title>{data[i].title}</title>
                </circle>
              ) : null,
            )}
            <circle
              cx={last.x}
              cy={last.y}
              r="1.6"
              className="fill-accent stroke-accent-foreground"
              strokeWidth="0.6"
            />
          </svg>
        </div>
      </div>

      <div className="relative ml-12 mt-2 h-4" aria-hidden="true">
        {xTickIndices(data.length).map((idx) => {
          const position = data.length === 1 ? 50 : ((idx + 0.5) / data.length) * 100;
          const edge =
            idx === 0 ? "translate-x-0" : idx === data.length - 1 ? "-translate-x-full" : "-translate-x-1/2";
          return (
            <span
              key={idx}
              className={cn(
                "absolute top-0 whitespace-nowrap font-mono text-xs tabular-nums text-muted",
                edge,
              )}
              style={{ left: `${position}%` }}
            >
              {data[idx].label}
            </span>
          );
        })}
      </div>

      <div className="mt-2.5 flex justify-between gap-3 border-t border-separator pt-2.5 text-xs text-muted">
        <span>
          <b className="font-medium text-foreground">{t("Peak")}</b> {NUMBER.format(peak)}{" "}
          {t("at")} {data[peakIndex].label}
        </span>
        <span>
          {data.length} {t("buckets")}
        </span>
      </div>
    </div>
  );
}

export interface LineSeries {
  name: string;
  color: string;
  values: number[];
  /** Hover text per point; falls back to "name: value". */
  titles?: string[];
}

/**
 * Several series on one set of axes, for when the question is "how do these move
 * together" rather than "what is each value". Same stretched-viewBox trick as Line.
 */
export function MultiLine({
  labels,
  series,
  height = 220,
  label,
  emptyHint,
}: {
  labels: string[];
  series: LineSeries[];
  height?: number;
  label?: string;
  emptyHint?: string;
}) {
  const { t } = useI18n();
  const count = labels.length;
  const peak = Math.max(0, ...series.flatMap((s) => s.values));
  if (count === 0 || peak === 0) {
    return (
      <div className="px-5 pb-4 pt-4">
        <div className="flex min-w-0 gap-2.5" style={{ height }}>
          <div className="relative flex min-w-0 flex-1 items-center justify-center">
            <div className="pointer-events-none absolute inset-0" aria-hidden="true">
              <span
                className="absolute inset-x-0 border-t border-solid border-border"
                style={{ bottom: 0 }}
              />
            </div>
            <p className="relative m-0 text-center text-[13px] text-muted">
              {emptyHint ?? t("No traffic in this window.")}
            </p>
          </div>
        </div>
      </div>
    );
  }

  const ticks = axisTicks(peak);
  const top = Math.max(1, ticks[ticks.length - 1]);
  const width = 100;
  const x = (i: number) => (count === 1 ? width / 2 : (i / (count - 1)) * width);
  const y = (value: number) => 100 - (value / top) * 100;
  const peakIndex = series[0].values.indexOf(peak);

  return (
    <div className="px-5 pb-4 pt-4">
      <div className="flex min-w-0 gap-2.5" style={{ height }}>
        <div className="relative w-[38px] flex-none" aria-hidden="true">
          {ticks.map((tick) => (
            <span
              key={tick}
              className="absolute right-0 translate-y-1/2 whitespace-nowrap font-mono text-xs leading-none tabular-nums text-muted"
              style={{ bottom: `${(tick / top) * 100}%` }}
            >
              {NUMBER.format(tick)}
            </span>
          ))}
        </div>
        <div className="relative min-w-0 flex-1" role="img" aria-label={label}>
          <div className="pointer-events-none absolute inset-0" aria-hidden="true">
            {ticks.map((tick) => (
              <span
                key={tick}
                className={cn(
                  "absolute inset-x-0 border-t",
                  tick === 0 ? "border-solid border-border" : "border-dashed border-separator",
                )}
                style={{ bottom: `${(tick / top) * 100}%` }}
              />
            ))}
          </div>
          <svg
            viewBox={`0 0 ${width} 100`}
            preserveAspectRatio="none"
            width="100%"
            height="100%"
            aria-hidden="true"
            focusable="false"
            style={{ display: "block" }}
          >
            {series.map((s) => {
              const pts = s.values.map((v, i) => `${x(i).toFixed(2)},${y(v).toFixed(2)}`).join(" ");
              const area = `0,100 ${pts} ${width},100`;
              return (
                <g key={s.name}>
                  <polygon points={area} fill={s.color} opacity="0.14" />
                  <polyline
                    points={pts}
                    fill="none"
                    stroke={s.color}
                    strokeWidth="2"
                    vectorEffect="non-scaling-stroke"
                    strokeLinejoin="round"
                    strokeLinecap="round"
                  />
                  {s.values.map((v, i) =>
                    s.titles?.[i] ? (
                      <circle key={i} cx={x(i)} cy={y(v)} r="1.1" fill={s.color}>
                        <title>{s.titles[i]}</title>
                      </circle>
                    ) : null,
                  )}
                </g>
              );
            })}
          </svg>
        </div>
      </div>

      <div className="relative ml-12 mt-2 h-4" aria-hidden="true">
        {xTickIndices(count).map((idx) => {
          const position = count === 1 ? 50 : ((idx + 0.5) / count) * 100;
          const edge =
            idx === 0 ? "translate-x-0" : idx === count - 1 ? "-translate-x-full" : "-translate-x-1/2";
          return (
            <span
              key={idx}
              className={cn(
                "absolute top-0 whitespace-nowrap font-mono text-xs tabular-nums text-muted",
                edge,
              )}
              style={{ left: `${position}%` }}
            >
              {labels[idx]}
            </span>
          );
        })}
      </div>

      <div className="mt-2.5 flex justify-between gap-3 border-t border-separator pt-2.5 text-xs text-muted">
        <span>
          <b className="font-medium text-foreground">{t("Peak")}</b> {NUMBER.format(peak)} at{" "}
          {labels[peakIndex]}
        </span>
        <span>
          {count} {t("buckets")}
        </span>
      </div>

      <div className="flex flex-wrap gap-4 pt-2" aria-hidden="true">
        {series.map((s) => (
          <span key={s.name} className="inline-flex items-center gap-1.5 text-xs text-muted">
            <span
              className="inline-block h-[3px] w-[18px] rounded-sm"
              style={{ background: s.color }}
            />
            {s.name} · {NUMBER.format(s.values.reduce((a, b) => a + b, 0))}
          </span>
        ))}
      </div>
    </div>
  );
}
