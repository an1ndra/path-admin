import { useMemo, useState, type FormEvent } from "react";
import { useNavigate, useSearch } from "@tanstack/react-router";
import { api } from "../api";
import { useAsync } from "../useAsync";
import { useI18n } from "../i18n";
import { when } from "../format";
import { downloadCsv, stampedName, toCsv } from "../lib/csv";
import { Empty, SkeletonTable, Updating } from "../components/ui";
import { Button, Card, Chip, Input, Label, ListBox, Select, Table } from "@heroui/react";
import { ErrorNote } from "../components/ErrorNote";
import { useToast } from "../components/Toast";
import { Dialog } from "../components/Dialog";
import { Copy as CopyIcon, Eye } from "../components/icons";
import type { AuditRow } from "../types";
import type { AuditSearch } from "../lib/search";

const LIMIT = 100;

function pretty(details: string | null | undefined): string {
  if (!details) return "";
  try {
    return JSON.stringify(JSON.parse(details), null, 2);
  } catch {
    return details;
  }
}

function requestIdOf(details: string | null | undefined): string | null {
  if (!details) return null;
  try {
    const parsed = JSON.parse(details) as Record<string, unknown>;
    const value = parsed.request_id ?? parsed.requestId ?? parsed["request-id"];
    return typeof value === "string" ? value : null;
  } catch {
    return null;
  }
}

const TIME_WINDOWS = [
  { id: "24h", label: "Last 24 hours", days: 1 },
  { id: "7d", label: "Last 7 days", days: 7 },
  { id: "30d", label: "Last 30 days", days: 30 },
  { id: "all", label: "All time", days: 0 },
];

/** Every mutating admin action, with the actor behind it. Append-only and read-only. */
export function AuditPage() {
  const { t } = useI18n();
  const navigate = useNavigate();
  const search = useSearch({ strict: false }) as AuditSearch;
  const action = search.action ?? "";
  const page = search.page ?? 0;
  const toast = useToast();
  const [draft, setDraft] = useState("");
  const [queryText, setQueryText] = useState("");
  const [actor, setActor] = useState("");
  const [windowId, setWindowId] = useState("7d");
  const [viewing, setViewing] = useState<AuditRow | null>(null);

  function go(nextAction: string, nextPage: number) {
    const params = new URLSearchParams();
    if (nextAction) params.set("action", nextAction);
    if (nextPage > 0) params.set("page", String(nextPage));
    const query = params.toString();
    navigate({ href: query ? `/audit?${query}` : "/audit" });
  }

  const params = new URLSearchParams({ limit: String(LIMIT), page: String(page) });
  if (action) params.set("action", action);
  const query = params.toString();
  const audit = useAsync(
    (signal) => api<AuditRow[]>(`/admin/audit?${query}`, { signal }),
    [query],
    `admin:audit:${query}`,
  );

  function apply(event: FormEvent) {
    event.preventDefault();
    setQueryText(draft.trim());
  }

  const rows = audit.data ?? [];
  const knownActors = useMemo(() => [...new Set(rows.map((row) => row.actor))].sort(), [rows]);
  const activeWindow = TIME_WINDOWS.find((item) => item.id === windowId) ?? TIME_WINDOWS[1];
  const cutoff = activeWindow.days > 0 ? Date.now() - activeWindow.days * 86400000 : 0;
  const needle = queryText.toLowerCase();
  const displayed = rows.filter((row) => {
    if (actor && row.actor !== actor) return false;
    if (cutoff > 0) {
      const at = new Date(row.at).getTime();
      if (Number.isFinite(at) && at < cutoff) return false;
    }
    if (!needle) return true;
    return `${row.actor} ${row.action} ${row.target ?? ""} ${requestIdOf(row.details) ?? ""}`
      .toLowerCase()
      .includes(needle);
  });
  const firstShown = displayed.length === 0 ? 0 : page * LIMIT + 1;
  const lastShown = page * LIMIT + displayed.length;
  const pageCount = rows.length < LIMIT && page === 0 ? 1 : page + 2;
  const pageNumbers = Array.from({ length: Math.min(pageCount, 7) }, (_, index) => index);

  async function copyDetails(row: AuditRow) {
    try {
      await navigator.clipboard.writeText(pretty(row.details ?? ""));
      toast.success(t("Copied"));
    } catch {
      toast.error(t("Copy failed"));
    }
  }

  // Offer the actions already seen on this page as you type, instead of asking the
  // operator to remember exact names like "system-prompt.update".
  const knownActions = useMemo(
    () => [...new Set(rows.map((row) => row.action))].sort(),
    [rows],
  );

  function exportCsv() {
    const csv = toCsv<AuditRow>(
      [
        { key: t("at"), header: t("When"), value: (row) => row.at },
        { key: "actor", header: t("Actor"), value: (row) => row.actor },
        { key: "action", header: t("Action"), value: (row) => row.action },
        { key: "target", header: t("Target"), value: (row) => row.target },
        { key: "details", header: t("Details"), value: (row) => row.details },
      ],
      rows,
    );
    downloadCsv(stampedName(action ? `audit-${action.replace(/[^a-z0-9.-]+/gi, "-")}` : "audit"), csv);
  }

  return (
    <>
      <header className="mb-4 flex flex-wrap items-start justify-between gap-3">
        <div className="flex min-w-0 flex-col gap-1.5">
          <h1 className="m-0 text-[28px] font-medium leading-tight  text-foreground">
            {t("Audit")}
          </h1>
          <p className="m-0 max-w-[74ch] text-[13px] leading-relaxed text-muted">
            {t("Every admin write, with actor, action, target and request id. Read-only and exportable.")}
          </p>
        </div>
        <div className="ml-auto flex flex-wrap items-center gap-2">
          {audit.loading && audit.data ? <Updating label={t("Refreshing audit…")} /> : null}
          <Button
            type="button"
            variant="secondary"
            className="h-9 rounded-[10px] border border-separator bg-surface px-4 text-[13px] font-normal text-foreground"
            onPress={exportCsv}
            isDisabled={rows.length === 0}
          >
            {t("Export CSV")}
          </Button>
        </div>
      </header>

      <form
        className="mb-5 flex flex-wrap items-center gap-2 rounded-2xl border border-separator bg-surface p-3"
        onSubmit={apply}
      >
        <Input
          type="search"
          variant="secondary"
          aria-label={t("Search actor, action or target")}
          className="h-10 min-w-[240px] flex-1 rounded-xl text-[13px]"
          value={draft}
          placeholder={t("Search audit")}
          onChange={(e) => setDraft(e.target.value)}
        />
        <Select
          className="w-[156px]"
          variant="secondary"
          value={action || "__all__"}
          aria-label={t("Actions")}
          onChange={(value) => {
            if (typeof value !== "string") return;
            go(value === "__all__" ? "" : value, 0);
          }}
        >
          <Label className="sr-only">{t("Actions")}</Label>
          <Select.Trigger className="h-10 rounded-xl text-[13px]">
            <Select.Value />
            <Select.Indicator />
          </Select.Trigger>
          <Select.Popover>
            <ListBox>
              <ListBox.Item id="__all__" textValue={t("All actions")}>
                {t("All actions")}
                <ListBox.ItemIndicator />
              </ListBox.Item>
              {knownActions.map((name) => (
                <ListBox.Item key={name} id={name} textValue={name}>
                  {name}
                  <ListBox.ItemIndicator />
                </ListBox.Item>
              ))}
            </ListBox>
          </Select.Popover>
        </Select>
        <Select
          className="w-[152px]"
          variant="secondary"
          value={actor || "__all__"}
          aria-label={t("Actors")}
          onChange={(value) => {
            if (typeof value === "string") setActor(value === "__all__" ? "" : value);
          }}
        >
          <Label className="sr-only">{t("Actors")}</Label>
          <Select.Trigger className="h-10 rounded-xl text-[13px]">
            <Select.Value />
            <Select.Indicator />
          </Select.Trigger>
          <Select.Popover>
            <ListBox>
              <ListBox.Item id="__all__" textValue={t("All actors")}>
                {t("All actors")}
                <ListBox.ItemIndicator />
              </ListBox.Item>
              {knownActors.map((name) => (
                <ListBox.Item key={name} id={name} textValue={name}>
                  {name}
                  <ListBox.ItemIndicator />
                </ListBox.Item>
              ))}
            </ListBox>
          </Select.Popover>
        </Select>
        <Select
          className="w-[156px]"
          variant="secondary"
          value={windowId}
          aria-label={t("Time range")}
          onChange={(value) => {
            if (typeof value === "string") setWindowId(value);
          }}
        >
          <Label className="sr-only">{t("Time range")}</Label>
          <Select.Trigger className="h-10 rounded-xl text-[13px]">
            <Select.Value />
            <Select.Indicator />
          </Select.Trigger>
          <Select.Popover>
            <ListBox>
              {TIME_WINDOWS.map((item) => (
                <ListBox.Item key={item.id} id={item.id} textValue={t(item.label)}>
                  {t(item.label)}
                  <ListBox.ItemIndicator />
                </ListBox.Item>
              ))}
            </ListBox>
          </Select.Popover>
        </Select>
        <div className="ml-auto flex items-center gap-2.5">
          <span className="whitespace-nowrap text-xs text-muted">
            {displayed.length} {t("events")}
          </span>
          <Button type="submit" className="h-10 rounded-xl px-4 text-[13px]">
            {t("Apply filters")}
          </Button>
        </div>
      </form>

      <Card className="gap-0 overflow-hidden rounded-2xl border border-separator bg-surface p-0 text-foreground shadow-surface">
        <header className="flex flex-wrap items-start justify-between gap-3 px-5 pb-4 pt-5">
          <div className="flex items-center gap-2.5">
            <h2 className="m-0 text-[15px] font-medium leading-5  text-foreground">
              {t("Audit log")}
            </h2>
            <Chip variant="soft" size="sm">
              <Chip.Label className="px-0 text-xs">{t("Read-only")}</Chip.Label>
            </Chip>
          </div>
          <div className="flex items-center gap-2 pt-0.5 text-xs text-muted">
            <span>{t("Newest first")}</span>
          </div>
        </header>
        {audit.loading && !audit.data ? (
          <SkeletonTable rows={8} columns={6} />
        ) : audit.error ? (
          <ErrorNote error={audit.error} />
        ) : rows.length === 0 ? (
          <Empty title={t("No matching audit entries")}>
            {action ? t("Try a different action name, or clear the filter.") : t("No admin writes yet.")}
          </Empty>
        ) : displayed.length === 0 ? (
          <Empty
            title={t("No matching audit entries")}
            action={
              <Button
                type="button"
                variant="ghost"
                onPress={() => {
                  setDraft("");
                  setQueryText("");
                  setActor("");
                  setWindowId("all");
                  if (action) go("", 0);
                }}
              >
                {t("Clear filters")}
              </Button>
            }
          >
            {t("Try a different search, actor or time range.")}
          </Empty>
        ) : (
          <>
            <div className="px-4 pb-1">
              <Table>
                <Table.ScrollContainer>
                  <Table.Content aria-label={t("Audit log")} className="min-w-[880px]">
                    <Table.Header className="bg-surface-secondary [&_th]:h-10 [&_th]:py-2 [&_th]:text-xs [&_th]:font-normal [&_th]:text-muted [&_th:first-child]:rounded-l-full [&_th:last-child]:rounded-r-full">
                      <Table.Column isRowHeader>{t("Time")}</Table.Column>
                      <Table.Column>{t("Actor")}</Table.Column>
                      <Table.Column>{t("Action")}</Table.Column>
                      <Table.Column>{t("Target")}</Table.Column>
                      <Table.Column>{t("Request ID")}</Table.Column>
                      <Table.Column className="w-[100px] text-right">{t("Actions")}</Table.Column>
                    </Table.Header>
                    <Table.Body>
                      {displayed.map((row) => {
                        const requestId = requestIdOf(row.details);
                        return (
                          <Table.Row key={row.id} id={row.id}>
                            <Table.Cell className="whitespace-nowrap font-mono text-xs text-muted">
                              <span title={when(row.at)}>
                                {new Date(row.at).toLocaleTimeString([], {
                                  hour: "2-digit",
                                  minute: "2-digit",
                                  second: "2-digit",
                                  hour12: false,
                                })}
                              </span>
                            </Table.Cell>
                            <Table.Cell>
                              <div className="text-[13px] font-medium leading-5 text-foreground">{row.actor}</div>
                              <div className="text-xs leading-4 text-muted">{t("admin")}</div>
                            </Table.Cell>
                            <Table.Cell className="whitespace-nowrap font-mono text-xs text-accent-soft-foreground">
                              {row.action}
                            </Table.Cell>
                            <Table.Cell className="max-w-[220px] text-[13px] text-foreground">
                              <span className="block truncate" title={row.target ?? ""}>
                                {row.target ?? "—"}
                              </span>
                            </Table.Cell>
                            <Table.Cell className="max-w-[140px] font-mono text-xs text-muted">
                              <span className="block truncate">{requestId ?? "—"}</span>
                            </Table.Cell>
                            <Table.Cell className="whitespace-nowrap text-right">
                              <div className="flex items-center justify-end gap-0.5">
                                <Button
                                  isIconOnly
                                  size="sm"
                                  variant="ghost"
                                  className="size-7 min-w-7 rounded-lg text-muted data-[hover=true]:text-foreground"
                                  aria-label={t("View details for {action}", { action: row.action })}
                                  onPress={() => setViewing(row)}
                                >
                                  <Eye size={15} />
                                </Button>
                                <Button
                                  isIconOnly
                                  size="sm"
                                  variant="ghost"
                                  className="size-7 min-w-7 rounded-lg text-muted data-[hover=true]:text-foreground"
                                  aria-label={t("Copy details for {action}", { action: row.action })}
                                  onPress={() => void copyDetails(row)}
                                >
                                  <CopyIcon size={15} />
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
            </div>
            <div className="flex flex-wrap items-center justify-between gap-2 border-t border-separator px-5 py-3.5">
              <span className="text-xs text-muted">
                {t("Showing {first}–{last} of {count} events", {
                  first: firstShown,
                  last: lastShown,
                  count: displayed.length,
                })}
              </span>
              <div className="flex items-center gap-1">
                <Button
                  size="sm"
                  variant="ghost"
                  className="h-8 rounded-lg px-2.5 text-xs text-muted data-[hover=true]:text-foreground"
                  isDisabled={page === 0}
                  onPress={() => go(action, Math.max(0, page - 1))}
                >
                  {t("Previous")}
                </Button>
                {pageNumbers.map((index) => (
                  <Button
                    key={index}
                    size="sm"
                    variant="ghost"
                    aria-label={t("Page {page}", { page: index + 1 })}
                    aria-current={page === index ? "page" : undefined}
                    className={
                      page === index
                        ? "size-7 min-w-7 rounded-lg bg-accent p-0 text-xs font-medium text-accent-foreground"
                        : "size-7 min-w-7 rounded-lg p-0 text-xs font-normal text-muted data-[hover=true]:bg-surface-secondary data-[hover=true]:text-foreground"
                    }
                    onPress={() => go(action, index)}
                  >
                    {index + 1}
                  </Button>
                ))}
                <Button
                  size="sm"
                  variant="ghost"
                  className="h-8 rounded-lg px-2.5 text-xs text-muted data-[hover=true]:text-foreground"
                  isDisabled={rows.length < LIMIT}
                  onPress={() => go(action, page + 1)}
                >
                  {t("Next")}
                </Button>
              </div>
            </div>
          </>
        )}
      </Card>

      {viewing ? (
        <Dialog
          title={t("Audit entry")}
          lede={`${viewing.actor} · ${viewing.action}`}
          onClose={() => setViewing(null)}
          actions={
            <Button type="button" variant="secondary" onPress={() => setViewing(null)}>
              {t("Close")}
            </Button>
          }
        >
          <dl className="grid grid-cols-[110px_1fr] gap-x-3 gap-y-2 text-sm">
            <dt className="text-muted">{t("Time")}</dt>
            <dd className="m-0 text-foreground">{when(viewing.at)}</dd>
            <dt className="text-muted">{t("Actor")}</dt>
            <dd className="m-0 text-foreground">{viewing.actor}</dd>
            <dt className="text-muted">{t("Action")}</dt>
            <dd className="m-0 font-mono text-accent-soft-foreground">{viewing.action}</dd>
            <dt className="text-muted">{t("Target")}</dt>
            <dd className="m-0 text-foreground">{viewing.target ?? "—"}</dd>
          </dl>
          <pre className="mt-4 max-h-72 overflow-auto rounded-xl border border-separator bg-background-secondary p-3 font-mono text-xs text-foreground">
            {pretty(viewing.details) || "—"}
          </pre>
        </Dialog>
      ) : null}
    </>
  );
}
