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
  height = 148,
  format,
  axisFormat,
  label,
  note,
  emptyHint,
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
}) {
  const { t } = useI18n();
  const tickLabel = axisFormat ?? ((value: number) => NUMBER.format(value));

  if (data.length === 0) {
    return (
      <div className="dash-chart dash-chart-empty">
        <div className="dash-chart-plot" style={{ height }}>
          <div className="dash-chart-area">
            <div className="dash-chart-grid" aria-hidden="true">
              <span className="is-base" style={{ bottom: 0 }} />
            </div>
            <p className="dash-chart-empty-msg">{emptyHint ?? t("No traffic in this window.")}</p>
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

  return (
    <div className="dash-chart">
      <div className="dash-chart-plot" style={{ height }}>
        <div className="dash-chart-y" aria-hidden="true">
          {ticks.map((tick) => (
            <span key={tick} style={{ bottom: `${(tick / top) * 100}%` }}>
              {tickLabel(tick)}
            </span>
          ))}
        </div>
        <div className="dash-chart-area">
          <div className="dash-chart-grid" aria-hidden="true">
            {ticks.map((tick) => (
              <span
                key={tick}
                className={tick === 0 ? "is-base" : ""}
                style={{ bottom: `${(tick / top) * 100}%` }}
              />
            ))}
          </div>
          <div
            className="dash-chart-bars"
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
              const isPeak = d.value === peak.value && d.value > 0;
              return (
                <div
                  key={i}
                  className="dash-bar-slot"
                  title={d.title ?? `${d.label}: ${format(d.value)}`}
                >
                  <div
                    className={isPeak ? "dash-bar is-peak" : "dash-bar"}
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

      <div className="dash-chart-x" aria-hidden="true">
        {indices.map((idx) => {
          const position = data.length === 1 ? 50 : ((idx + 0.5) / data.length) * 100;
          const edge = idx === 0 ? " is-first" : idx === data.length - 1 ? " is-last" : "";
          return (
            <span
              key={idx}
              className={`dash-chart-x-label${edge}`}
              style={{ left: `${position}%` }}
            >
              {data[idx].label}
            </span>
          );
        })}
      </div>

      <div className="dash-chart-foot">
        <span>
          <b>{t("Peak")}</b> {format(peak.value)} {t("at")} {peak.label}
        </span>
        <span>{data.length} {t("buckets")}</span>
      </div>

      {note ? <p className="dash-chart-note">{note}</p> : null}
    </div>
  );
}

/** A 24-bar thumbnail of the same series, for a KPI card. */
export function Spark({ values, height = 32 }: { values: number[]; height?: number }) {
  if (values.length === 0) return null;
  const max = Math.max(...values, 1);
  return (
    <div className="dash-spark" style={{ height }} aria-hidden="true">
      {values.map((value, i) => (
        <span
          key={i}
          className={i === values.length - 1 ? "dash-spark-bar is-latest" : "dash-spark-bar"}
          style={{ height: `${value === 0 ? 0 : Math.max(8, (value / max) * 100)}%` }}
        />
      ))}
    </div>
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
  if (data.length === 0) return <p className="empty">{t("Nothing to rank yet.")}</p>;
  // Scale to the largest value, not to 1: spend per model is often sub-dollar,
  // and a floor of 1 made every bar invisible (0.01% width).
  const peak = Math.max(...data.map((d) => d.value));
  const max = peak > 0 ? peak : 1;

  return (
    <div className="dash-rank">
      {data.map((d) => (
        <div className="dash-rank-row" key={d.label} title={d.title}>
          <span className="dash-rank-label">{d.label}</span>
          <span className="dash-rank-track">
            <span className="dash-rank-fill" style={{ width: `${(d.value / max) * 100}%` }} />
          </span>
          <span className="dash-rank-value">{format(d.value)}</span>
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
  height = 148,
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
      <div className="dash-chart dash-chart-empty">
        <div className="dash-chart-plot" style={{ height }}>
          <div className="dash-chart-area">
            <div className="dash-chart-grid" aria-hidden="true">
              <span className="is-base" style={{ bottom: 0 }} />
            </div>
            <p className="dash-chart-empty-msg">{emptyHint ?? t("No traffic in this window.")}</p>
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
    <div className="dash-chart">
      <div className="dash-chart-plot" style={{ height }}>
        <div className="dash-chart-y" aria-hidden="true">
          {ticks.map((tick) => (
            <span key={tick} style={{ bottom: `${(tick / top) * 100}%` }}>
              {NUMBER.format(tick)}
            </span>
          ))}
        </div>
        <div className="dash-chart-area" role="img" aria-label={label}>
          <div className="dash-chart-grid" aria-hidden="true">
            {ticks.map((tick) => (
              <span
                key={tick}
                className={tick === 0 ? "is-base" : ""}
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
            <polygon points={area} fill="var(--accent)" opacity="0.16" />
            <polyline
              points={line}
              fill="none"
              stroke="var(--accent)"
              strokeWidth="2"
              vectorEffect="non-scaling-stroke"
              strokeLinejoin="round"
              strokeLinecap="round"
            />
            {points.map((p, i) =>
              data[i].title ? (
                <circle key={i} cx={p.x} cy={p.y} r="1.1" fill="var(--accent)">
                  <title>{data[i].title}</title>
                </circle>
              ) : null,
            )}
            <circle cx={last.x} cy={last.y} r="1.6" fill="var(--accent)" stroke="var(--accent-ink, #fff)" strokeWidth="0.6" />
          </svg>
        </div>
      </div>

      <div className="dash-chart-x" aria-hidden="true">
        {xTickIndices(data.length).map((idx) => {
          const position = data.length === 1 ? 50 : ((idx + 0.5) / data.length) * 100;
          const edge = idx === 0 ? " is-first" : idx === data.length - 1 ? " is-last" : "";
          return (
            <span
              key={idx}
              className={`dash-chart-x-label${edge}`}
              style={{ left: `${position}%` }}
            >
              {data[idx].label}
            </span>
          );
        })}
      </div>

      <div className="dash-chart-foot">
        <span>
          <b>{t("Peak")}</b> {NUMBER.format(peak)} {t("at")} {data[peakIndex].label}
        </span>
        <span>{data.length} {t("buckets")}</span>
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
  height = 148,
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
      <div className="dash-chart dash-chart-empty">
        <div className="dash-chart-plot" style={{ height }}>
          <div className="dash-chart-area">
            <div className="dash-chart-grid" aria-hidden="true">
              <span className="is-base" style={{ bottom: 0 }} />
            </div>
            <p className="dash-chart-empty-msg">{emptyHint ?? t("No traffic in this window.")}</p>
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
    <div className="dash-chart">
      <div className="dash-chart-plot" style={{ height }}>
        <div className="dash-chart-y" aria-hidden="true">
          {ticks.map((tick) => (
            <span key={tick} style={{ bottom: `${(tick / top) * 100}%` }}>
              {NUMBER.format(tick)}
            </span>
          ))}
        </div>
        <div className="dash-chart-area" role="img" aria-label={label}>
          <div className="dash-chart-grid" aria-hidden="true">
            {ticks.map((tick) => (
              <span
                key={tick}
                className={tick === 0 ? "is-base" : ""}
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

      <div className="dash-chart-x" aria-hidden="true">
        {xTickIndices(count).map((idx) => {
          const position = count === 1 ? 50 : ((idx + 0.5) / count) * 100;
          const edge = idx === 0 ? " is-first" : idx === count - 1 ? " is-last" : "";
          return (
            <span key={idx} className={`dash-chart-x-label${edge}`} style={{ left: `${position}%` }}>
              {labels[idx]}
            </span>
          );
        })}
      </div>

      <div className="dash-chart-foot">
        <span>
          <b>{t("Peak")}</b> {NUMBER.format(peak)} at {labels[peakIndex]}
        </span>
        <span>{count} {t("buckets")}</span>
      </div>

      <div style={{ display: "flex", gap: 16, flexWrap: "wrap", paddingTop: 8 }} aria-hidden="true">
        {series.map((s) => (
          <span key={s.name} style={{ display: "inline-flex", alignItems: "center", gap: 6, fontSize: 12, color: "var(--muted)" }}>
            <span
              style={{
                width: 18,
                height: 3,
                borderRadius: 2,
                background: s.color,
                display: "inline-block",
              }}
            />
            {s.name} · {NUMBER.format(s.values.reduce((a, b) => a + b, 0))}
          </span>
        ))}
      </div>
    </div>
  );
}
