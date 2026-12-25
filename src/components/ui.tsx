import { useId, type ReactNode } from "react";
import {
  Card,
  Chip,
  Skeleton as HeroSkeleton,
  Spinner,
  cn,
  type ChipVariants,
} from "@heroui/react";

/**
 * A titled section. The header carries an optional hint and an actions slot (a count,
 * a filter, a link) so panels stay scannable without inventing one-off headers.
 */
export function Panel({
  title,
  hint,
  actions,
  className,
  children,
}: {
  title: string;
  hint?: string;
  actions?: ReactNode;
  className?: string;
  children: ReactNode;
}) {
  const id = useId();
  return (
    <Card
      aria-labelledby={id}
      className={cn(
        "mb-[18px] gap-0 overflow-hidden rounded-2xl border border-separator bg-surface p-0 text-foreground shadow-surface",
        className,
      )}
    >
      <header className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2 border-b border-separator px-5 py-[14px]">
        <h2
          id={id}
          className="m-0 text-sm font-medium  text-foreground"
        >
          {title}
        </h2>
        {hint || actions ? (
          <div className="flex items-center gap-3">
            {hint ? <span className="text-xs text-muted">{hint}</span> : null}
            {actions}
          </div>
        ) : null}
      </header>
      <div className="overflow-x-auto">{children}</div>
    </Card>
  );
}

export function Stat({
  label,
  value,
  sub,
}: {
  label: string;
  value: string;
  sub?: string;
}) {
  return (
    <Card className="gap-1 rounded-2xl border border-separator bg-surface p-4 shadow-surface">
      <span className="text-xs   text-muted">{label}</span>
      <span className="text-[26px] font-medium leading-tight  text-foreground">
        {value}
      </span>
      {sub ? <span className="text-xs text-muted">{sub}</span> : null}
    </Card>
  );
}

type BadgeColor = NonNullable<ChipVariants["color"]>;

function badgeColor(tone: string): BadgeColor {
  switch (tone) {
    case "good":
      return "success";
    case "warn":
      return "warning";
    case "bad":
      return "danger";
    case "info":
      return "accent";
    default:
      return "default";
  }
}

/**
 * Status pill. `tone` maps to the console's semantic colours; `dot` adds a small state
 * marker for enabled/disabled-style badges.
 */
export function Badge({
  tone = "neutral",
  dot = false,
  title,
  children,
}: {
  tone?: string;
  dot?: boolean;
  title?: string;
  children: ReactNode;
}) {
  return (
    <Chip
      color={badgeColor(tone)}
      variant="soft"
      size="sm"
      title={title}
      className="items-center gap-1.5 px-2.5 py-0.5 text-xs leading-5"
    >
      {dot ? (
        <span className="size-1.5 shrink-0 rounded-full bg-current" aria-hidden="true" />
      ) : null}
      <Chip.Label className="px-0">{children}</Chip.Label>
    </Chip>
  );
}

/**
 * Empty state: a short title, one line of context and an optional call to action.
 * Text-only usage (`<Empty>{t("No routes yet.")}</Empty>`) still works.
 */
export function Empty({
  title,
  action,
  children,
}: {
  title?: string;
  action?: ReactNode;
  children?: ReactNode;
}) {
  return (
    <div className="flex flex-col items-center gap-2 px-5 py-9 text-center">
      {title ? <p className="m-0 text-sm font-medium text-foreground">{title}</p> : null}
      {children ? (
        <p className="m-0 max-w-[52ch] text-[13px] leading-relaxed text-muted">{children}</p>
      ) : null}
      {action ? <div className="mt-1.5">{action}</div> : null}
    </div>
  );
}

/** Announced to assistive tech; the spinner is decorative. */
export function Loading({ label = "Loading…" }: { label?: string }) {
  return (
    <div
      className="flex items-center gap-2.5 px-4 py-4 text-[13px] text-muted"
      role="status"
      aria-live="polite"
    >
      <Spinner
        size="sm"
        color="accent"
        aria-hidden="true"
        aria-label={undefined}
        role="presentation"
      />
      <span>{label}</span>
    </div>
  );
}

/**
 * A single skeleton block. Skeletons keep the page's rhythm while content loads, so the
 * shell never collapses to a spinner and the layout does not jump when data arrives.
 */
export function Skeleton({
  className,
  width,
  height,
}: {
  className?: string;
  width?: string | number;
  height?: string | number;
}) {
  return (
    <HeroSkeleton
      aria-hidden="true"
      className={cn("inline-block min-h-2.5 rounded-md align-middle", className)}
      style={{
        width: typeof width === "number" ? `${width}px` : width,
        height: typeof height === "number" ? `${height}px` : height,
      }}
    />
  );
}

/** Placeholder rows shaped like a data table, used while a table makes its first request. */
export function SkeletonTable({ rows = 6, columns = 6 }: { rows?: number; columns?: number }) {
  return (
    <div className="px-3.5 pb-3 pt-1.5" aria-hidden="true">
      <div
        className="grid min-h-[34px] items-center gap-3.5 border-b border-border py-2"
        style={{ gridTemplateColumns: `repeat(${columns}, minmax(0, 1fr))` }}
      >
        {Array.from({ length: columns }, (_, i) => (
          <Skeleton key={i} className="h-2.5 w-full max-w-[110px]" />
        ))}
      </div>
      {Array.from({ length: rows }, (_, row) => (
        <div
          key={row}
          className="grid min-h-[38px] items-center gap-3.5 border-b border-separator py-2 last:border-b-0"
          style={{ gridTemplateColumns: `repeat(${columns}, minmax(0, 1fr))` }}
        >
          {Array.from({ length: columns }, (_, column) => (
            <Skeleton
              key={column}
              className={column === 0 ? "h-2.5 w-full max-w-[150px]" : "h-2.5 w-full max-w-[110px]"}
            />
          ))}
        </div>
      ))}
    </div>
  );
}

/** Placeholder rows for definition lists such as session, gateway or guardrail facts. */
export function SkeletonFacts({ rows = 5 }: { rows?: number }) {
  return (
    <div
      className="grid grid-cols-[repeat(auto-fit,minmax(190px,1fr))] gap-x-5 gap-y-3.5 p-4"
      aria-hidden="true"
    >
      {Array.from({ length: rows }, (_, i) => (
        <div className="flex flex-col gap-1.5" key={i}>
          <Skeleton className="h-2 w-[42%]" />
          <Skeleton className="h-3.5 w-[72%]" />
        </div>
      ))}
    </div>
  );
}

/** A quiet inline indicator for a background refresh that keeps the old data on screen. */
export function Updating({ label = "Updating…" }: { label?: string }) {
  return (
    <span
      className="inline-flex items-center gap-1.5 whitespace-nowrap text-xs text-muted"
      role="status"
      aria-live="polite"
    >
      <span
        className="size-1.5 animate-pulse rounded-full bg-accent motion-reduce:animate-none"
        aria-hidden="true"
      />
      {label}
    </span>
  );
}
