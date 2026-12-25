import { useState } from "react";
import { Button, Card, Checkbox, Chip, Input, Table } from "@heroui/react";
import { api, send } from "../api";
import { useAsync } from "../useAsync";
import { useI18n } from "../i18n";
import { useToast } from "../components/Toast";
import { capabilities } from "../capabilities";
import { num, when } from "../format";
import { downloadCsv, stampedName, toCsv } from "../lib/csv";
import { Empty, SkeletonTable, Updating } from "../components/ui";
import { CircleAlert, Globe, LockKeyhole, Pencil, Plus, ShieldCheck, Trash2 } from "../components/icons";
import { ErrorNote } from "../components/ErrorNote";
import {
  Fields,
  focusFirstError,
  useForm,
  type Errors,
  type FieldSpec,
} from "../components/form";
import { Dialog, DialogSection } from "../components/Dialog";
import { ConfirmDialog } from "../components/ConfirmDialog";
import type { IpObservationRow, IpRuleRow } from "../types";

const RULE_FIELDS: FieldSpec[] = [  {
    name: "cidr",
    label: "IP or CIDR",
    wide: true,
    required: true,
    placeholder: "203.0.113.0/24 or 203.0.113.9",
    hint: "IPv4 or IPv6; /32 (or /128) for one address",
  },
  {
    name: "scope",
    label: "Applies to",
    type: "select",
    options: [
      { value: "admin", label: "Console (/admin)" },
      { value: "api", label: "Public API (/v1)" },
      { value: "all", label: "Both" },
    ],
  },
  {
    name: "action",
    label: "Action",
    type: "select",
    options: [
      { value: "deny", label: "Deny" },
      { value: "allow", label: "Allow" },
    ],
  },
  {
    name: "note",
    label: "Note",
    wide: true,
    placeholder: "office VPN, abuse report, temporary block",
    hint: "shown in the rule list; optional",
  },
  {
    name: "expires_at",
    label: "Expires",
    wide: true,
    placeholder: "2026-12-31T18:00:00Z (optional)",
    hint: "ISO-8601 instant; blank means no expiry",
  },
];

/** Loopback, RFC1918, link-local and IPv6 ULA addresses are not public client IPs. */
function isInternal(ip: string): boolean {
  const value = ip.trim().toLowerCase();
  if (value === "::1" || value === "0:0:0:0:0:0:0:1" || value === "::") return true;
  if (value.startsWith("127.") || value.startsWith("10.")
      || value.startsWith("192.168.") || value.startsWith("169.254.")) return true;
  if (/^172\.(1[6-9]|2\d|3[01])\./.test(value)) return true;
  return /^f[cd][0-9a-f]{2}:/.test(value);
}

function ipv4InCidr(ip: string, cidr: string): boolean {
  const [range, bitsRaw] = cidr.split("/");
  const bits = Number(bitsRaw ?? 32);
  const ipv4 = /^\d+\.\d+\.\d+\.\d+$/;
  if (!ipv4.test(ip) || !ipv4.test(range)) return ip === range;
  const toInt = (addr: string) =>
    addr.split(".").reduce((acc, part) => ((acc << 8) + Number(part)) >>> 0, 0);
  const mask = bits === 0 ? 0 : (~0 << (32 - bits)) >>> 0;
  return (toInt(ip) & mask) === (toInt(range) & mask);
}

function ipMatchesCidr(ip: string, cidr: string): boolean {
  const base = cidr.split("/")[0];
  if (ip.includes(":") || base.includes(":")) {
    const normalized = base.toLowerCase().replace(/:$/, "");
    return ip.toLowerCase() === base.toLowerCase() || ip.toLowerCase().startsWith(normalized);
  }
  return ipv4InCidr(ip, cidr);
}

function MetricCard({
  label,
  value,
  sub,
}: {
  label: string;
  value: string;
  sub?: string;
  icon: React.ReactNode;
  tone?: "accent" | "danger" | "success" | "warning";
}) {
  return (
    <Card className="gap-1.5 rounded-2xl border border-separator bg-surface p-4 text-foreground shadow-surface">
      <span className="text-xs text-muted">{label}</span>
      <span className="text-[22px] font-medium leading-7  text-foreground">{value}</span>
      {sub ? <span className="text-xs leading-4 text-muted">{sub}</span> : null}
    </Card>
  );
}

/** IP allow/deny rules and the addresses that have reached the gateway. */
export function IpAccessPage() {
  const { t } = useI18n();
  const toast = useToast();
  const rules = useAsync(() => api<IpRuleRow[]>("/admin/ip-rules"), [], "admin:ip-rules");
  const observed = useAsync(
    () => api<IpObservationRow[]>("/admin/ip-observations?limit=200"),
    [],
    "admin:ip-observations",
  );
  const caps = useAsync(capabilities, [], "admin:capabilities");
  const canWrite = caps.data?.can_write !== false;
  const readOnlyHint = canWrite ? undefined : t("This token is read-only");
  const form = useForm({ scope: "all", action: "deny" });
  const [open, setOpen] = useState(false);
  const [publicOnly, setPublicOnly] = useState(false);
  const [view, setView] = useState<"rules" | "observed">("rules");
  const [pendingDelete, setPendingDelete] = useState<IpRuleRow | null>(null);
  const [pendingEdit, setPendingEdit] = useState<IpRuleRow | null>(null);
  const [query, setQuery] = useState("");
  const [ruleFilter, setRuleFilter] = useState<"all" | "allow" | "block">("all");
  const [page, setPage] = useState(0);
  const [deleteBusy, setDeleteBusy] = useState(false);
  const [deleteError, setDeleteError] = useState<unknown>(null);

  function openNew(cidr = "", scope = "all", ruleNote = "") {
    form.reset({ cidr, scope, action: "deny", note: ruleNote, expires_at: "" });
    setOpen(true);
  }

  async function save(): Promise<void> {
    const valid = form.validate(RULE_FIELDS, (values): Errors => {
      const errors: Errors = {};
      if (!values.cidr?.trim()) {
        errors.cidr = "An IP address or CIDR is required.";
      }
      if (values.expires_at?.trim()) {
        const parsed = Date.parse(values.expires_at.trim());
        if (Number.isNaN(parsed)) {
          errors.expires_at = "Use an ISO-8601 instant, e.g. 2026-12-31T18:00:00Z.";
        }
      }
      return errors;
    });
    if (!valid) {
      focusFirstError();
      return;
    }
    form.setBusy(true);
    form.setError(null);
    try {
      const saved = await send<IpRuleRow>("POST", "/admin/ip-rules", {
        cidr: form.values.cidr?.trim(),
        scope: form.values.scope,
        action: form.values.action,
        note: form.values.note?.trim() || null,
        expires_at: form.values.expires_at?.trim() || null,
      });
      toast.success(
        `${saved.action === "deny" ? "Blocked" : "Allowed"} ${saved.cidr} for ${
          saved.scope === "all" ? "the console and API" : saved.scope === "admin" ? "the console" : "the API"
        }.`,
      );
      await rules.reload();
      await observed.reload();
      setOpen(false);
    } catch (e) {
      form.setError(e);
    } finally {
      form.setBusy(false);
    }
  }

  async function toggle(row: IpRuleRow) {
    try {
      await send("PATCH", `/admin/ip-rules/${row.id}`, { enabled: !row.enabled });
      toast.success(`${row.cidr} ${row.enabled ? t("disabled") : t("enabled")}.`);
      await rules.reload();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Failed");
    }
  }

  async function remove(row: IpRuleRow) {
    setDeleteBusy(true);
    setDeleteError(null);
    try {
      await send("DELETE", `/admin/ip-rules/${row.id}`);
      toast.success(t("{cidr} deleted.", { cidr: row.cidr }));
      setPendingDelete(null);
      await rules.reload();
      await observed.reload();
    } catch (e) {
      setDeleteError(e);
    } finally {
      setDeleteBusy(false);
    }
  }

  const ruleRows = rules.data ?? [];
  const allObserved = observed.data ?? [];
  const observedRows = publicOnly ? allObserved.filter((row) => !isInternal(row.ip)) : allObserved;
  const activeRules = ruleRows.filter((row) => row.enabled && !row.expired);
  const allowedCount = activeRules.filter((row) => row.action === "allow").length;
  const blockedCount = activeRules.filter((row) => row.action === "deny").length;
  const publicCount = allObserved.filter((row) => !isInternal(row.ip)).length;
  const blockedObservations = allObserved.filter((row) => row.blocked);
  const deniedRequests = blockedObservations.reduce(
    (sum, row) => sum + (Number.isFinite(Number(row.requests)) ? Number(row.requests) : 0),
    0,
  );
  const hasRules = rules.data !== null;
  const hasObserved = observed.data !== null;
  const needle = query.trim().toLowerCase();
  const filteredRules = activeRules
    .concat(ruleRows.filter((row) => !activeRules.includes(row)))
    .filter((row) => {
      if (ruleFilter === "allow" && row.action !== "allow") return false;
      if (ruleFilter === "block" && row.action !== "deny") return false;
      if (!needle) return true;
      return `${row.cidr} ${row.note ?? ""} ${row.scope} ${row.created_by ?? ""}`
        .toLowerCase()
        .includes(needle);
    });
  const PAGE_SIZE = 8;
  const pageCount = Math.max(1, Math.ceil(filteredRules.length / PAGE_SIZE));
  const currentPage = Math.min(page, pageCount - 1);
  const pagedRules = filteredRules.slice(currentPage * PAGE_SIZE, (currentPage + 1) * PAGE_SIZE);
  const firstShown = filteredRules.length === 0 ? 0 : currentPage * PAGE_SIZE + 1;
  const lastShown = Math.min(filteredRules.length, (currentPage + 1) * PAGE_SIZE);
  const pageNumbers = Array.from({ length: Math.min(pageCount, 3) }, (_, index) => index);
  const filteredObserved = observedRows.filter((row) => {
    if (!needle) return true;
    return `${row.ip} ${row.country ?? ""} ${row.user_agent ?? ""} ${row.scope}`
      .toLowerCase()
      .includes(needle);
  });

  function matchesFor(rule: IpRuleRow) {
    const matches = allObserved.filter((row) => ipMatchesCidr(row.ip, rule.cidr));
    return {
      requests: matches.reduce((sum, row) => sum + (Number(row.requests) || 0), 0),
      last: matches.map((row) => row.last_seen).filter(Boolean).sort().at(-1) ?? null,
    };
  }

  function exportRules() {
    const csv = toCsv<IpRuleRow>(
      [
        { key: "cidr", header: t("CIDR"), value: (row) => row.cidr },
        { key: "action", header: t("Action"), value: (row) => row.action },
        { key: "scope", header: t("Scope"), value: (row) => row.scope },
        { key: "note", header: t("Note"), value: (row) => row.note ?? "" },
        { key: "enabled", header: t("Enabled"), value: (row) => (row.enabled ? "yes" : "no") },
        { key: "expires", header: t("Expires"), value: (row) => row.expires_at ?? "" },
        { key: "created_by", header: t("Created by"), value: (row) => row.created_by ?? "" },
        { key: "created_at", header: t("Created"), value: (row) => row.created_at ?? "" },
      ],
      ruleRows,
    );
    downloadCsv(stampedName("ip-rules"), csv);
  }

  return (
    <>
      <header className="mb-4 flex flex-wrap items-start justify-between gap-3">
        <div className="flex min-w-0 flex-col gap-1.5">
          <h1 className="m-0 text-[28px] font-medium leading-tight  text-foreground">
            {t("IP access")}
          </h1>
          <p className="m-0 max-w-[74ch] text-[13px] leading-relaxed text-muted">
            {t("Allow and deny rules evaluated before every gateway request.")}
          </p>
        </div>
        <div className="ml-auto flex flex-wrap items-center gap-2">
          <Button
            type="button"
            variant="secondary"
            className="h-9 rounded-[10px] border border-separator bg-surface px-4 text-[13px] font-normal text-foreground"
            onPress={exportRules}
            isDisabled={ruleRows.length === 0}
          >
            {t("Export rules")}
          </Button>
          <span className="inline-flex" title={readOnlyHint}>
            <Button
              type="button"
              className="h-9 rounded-[10px] px-4 text-[13px] font-medium"
              onPress={() => openNew()}
              isDisabled={!canWrite}
            >
              <Plus size={14} aria-hidden="true" />
              {t("Add rule")}
            </Button>
          </span>
        </div>
      </header>

      <div className="mb-5 grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <MetricCard
          label={t("Allowed IPs")}
          value={hasRules ? num(allowedCount) : "—"}
          sub={t("in active allow rules")}
          icon={<ShieldCheck size={15} />}
          tone="success"
        />
        <MetricCard
          label={t("Blocked IPs")}
          value={hasRules ? num(blockedCount) : "—"}
          sub={t("active deny rules")}
          icon={<LockKeyhole size={15} />}
          tone="danger"
        />
        <MetricCard
          label={t("Observed 24h")}
          value={hasObserved ? num(allObserved.length) : "—"}
          sub={t("{count} public", { count: publicCount })}
          icon={<Globe size={15} />}
          tone="accent"
        />
        <MetricCard
          label={t("Denied requests")}
          value={hasObserved ? num(deniedRequests) : "—"}
          sub={t("in the last 24 hours")}
          icon={<CircleAlert size={15} />}
          tone="warning"
        />
      </div>

      {!canWrite ? (
        <p
          className="mb-4 rounded-xl border border-warning/30 bg-warning-soft px-4 py-3 text-sm text-warning-soft-foreground"
          role="note"
        >
          {t("This token is read-only. Adding, enabling and deleting rules are disabled.")}
        </p>
      ) : null}

      <Card className="gap-0 overflow-hidden rounded-2xl border border-separator bg-surface p-0 text-foreground shadow-surface">
        <div className="flex flex-wrap items-center gap-2.5 px-5 pb-3.5 pt-5">
          <Input
            type="search"
            variant="secondary"
            value={query}
            onChange={(e) => {
              setQuery(e.target.value);
              setPage(0);
            }}
            placeholder={t("Search IP, CIDR or note…")}
            aria-label={t("Search IP, CIDR or note…")}
            className="h-9 w-[268px] max-w-full rounded-xl text-[13px]"
          />
          {view === "rules" ? (
            <div
              className="inline-flex h-9 items-center gap-0.5 rounded-xl bg-default-soft p-1"
              role="group"
              aria-label={t("Filter rules")}
            >
              {(
                [
                  ["all", `${t("All")} ${ruleRows.length}`],
                  ["allow", `${t("Allow")} ${allowedCount}`],
                  ["block", `${t("Block")} ${blockedCount}`],
                ] as const
              ).map(([id, label]) => (
                <Button
                  key={id}
                  type="button"
                  size="sm"
                  variant="ghost"
                  aria-pressed={ruleFilter === id}
                  className={
                    ruleFilter === id
                      ? "h-7 min-w-0 rounded-lg bg-accent-soft px-3 text-xs font-medium text-accent-soft-foreground"
                      : "h-7 min-w-0 rounded-lg px-3 text-xs font-normal text-muted data-[hover=true]:bg-surface-secondary data-[hover=true]:text-foreground"
                  }
                  onPress={() => {
                    setRuleFilter(id);
                    setPage(0);
                  }}
                >
                  {label}
                </Button>
              ))}
            </div>
          ) : (
            <Checkbox isSelected={publicOnly} onChange={setPublicOnly} variant="secondary">
              <Checkbox.Content>
                <Checkbox.Control>
                  <Checkbox.Indicator />
                </Checkbox.Control>
                <span className="text-xs text-muted">{t("Public addresses only")}</span>
              </Checkbox.Content>
            </Checkbox>
          )}
          <div className="ml-auto flex flex-wrap items-center gap-2 text-xs text-muted">
            {rules.loading && rules.data ? <Updating label={t("Refreshing rules…")} /> : null}
            <div
              className="inline-flex items-center gap-0.5 rounded-[10px] border border-separator bg-surface p-0.5"
              role="group"
              aria-label={t("IP access views")}
            >
              <Button
                type="button"
                size="sm"
                variant="ghost"
                aria-pressed={view === "rules"}
                className={
                  view === "rules"
                    ? "h-7 rounded-[10px] bg-surface-secondary px-3 text-xs font-medium text-foreground"
                    : "h-7 rounded-[10px] px-3 text-xs font-normal text-muted"
                }
                onPress={() => setView("rules")}
              >
                {t("Rules")} {ruleRows.length}
              </Button>
              <Button
                type="button"
                size="sm"
                variant="ghost"
                aria-pressed={view === "observed"}
                className={
                  view === "observed"
                    ? "h-7 rounded-[10px] bg-surface-secondary px-3 text-xs font-medium text-foreground"
                    : "h-7 rounded-[10px] px-3 text-xs font-normal text-muted"
                }
                onPress={() => setView("observed")}
              >
                {t("Observed")} {allObserved.length}
              </Button>
            </div>
            <span>
              {view === "rules"
                ? `${ruleRows.length} ${t("rules")} · ${t("enforced in order")}`
                : `${filteredObserved.length} ${t("addresses")}`}
            </span>
          </div>
        </div>

        {view === "rules" ? (
          rules.loading && !rules.data ? (
            <SkeletonTable rows={6} columns={7} />
          ) : rules.error ? (
            <ErrorNote error={rules.error} />
          ) : ruleRows.length === 0 ? (
            <Empty title={t("No IP rules")}>
              {t(
                "The gateway currently accepts every address that can reach it, subject to the usual auth and rate limits.",
              )}
            </Empty>
          ) : filteredRules.length === 0 ? (
            <Empty
              title={t("No matching rules")}
              action={
                <Button
                  type="button"
                  variant="ghost"
                  onPress={() => {
                    setQuery("");
                    setRuleFilter("all");
                  }}
                >
                  {t("Clear filters")}
                </Button>
              }
            />
          ) : (
            <>
              <Table>
                <Table.ScrollContainer>
                  <Table.Content aria-label={t("Rules")} className="min-w-[920px]">
                    <Table.Header className="bg-surface-secondary [&_th]:h-10 [&_th]:py-2 [&_th]:text-xs [&_th]:font-normal [&_th]:text-muted [&_th:first-child]:rounded-l-full [&_th:last-child]:rounded-r-full">
                      <Table.Column isRowHeader>{t("CIDR rule")}</Table.Column>
                      <Table.Column>{t("Action")}</Table.Column>
                      <Table.Column>{t("Applies to")}</Table.Column>
                      <Table.Column className="text-right">{t("Requests")}</Table.Column>
                      <Table.Column>{t("Last matched")}</Table.Column>
                      <Table.Column>{t("Created")}</Table.Column>
                      <Table.Column className="w-[86px] text-right">{t("Actions")}</Table.Column>
                    </Table.Header>
                    <Table.Body>
                      {pagedRules.map((row) => {
                        const stats = matchesFor(row);
                        return (
                          <Table.Row key={row.id} id={row.id}>
                            <Table.Cell>
                              <span className="block font-mono text-[13px] font-medium text-foreground">{row.cidr}</span>
                              <span className="block max-w-[260px] truncate text-xs leading-4 text-muted" title={row.note ?? ""}>
                                {row.note ?? t("no note")}
                                {row.expired ? ` · ${t("expired")}` : !row.enabled ? ` · ${t("disabled")}` : ""}
                              </span>
                            </Table.Cell>
                            <Table.Cell>
                              <Chip color={row.action === "deny" ? "danger" : "success"} size="sm" variant="soft">
                                <Chip.Label className="px-0 text-xs">
                                  {row.action === "deny" ? t("Block") : t("Allow")}
                                </Chip.Label>
                              </Chip>
                            </Table.Cell>
                            <Table.Cell>
                              <span className="block text-[13px] text-foreground">
                                {row.scope === "all" ? t("All keys") : row.scope === "admin" ? t("Console") : t("Public API")}
                              </span>
                              <span className="block text-xs leading-4 text-muted">
                                {row.created_by ?? t("gateway")}
                              </span>
                            </Table.Cell>
                            <Table.Cell className="text-right tabular-nums text-[13px] text-foreground">
                              {stats.requests > 0 ? num(stats.requests) : "—"}
                            </Table.Cell>
                            <Table.Cell className="whitespace-nowrap text-xs text-muted">
                              {when(stats.last)}
                            </Table.Cell>
                            <Table.Cell className="whitespace-nowrap text-xs text-muted">
                              {row.created_at ? when(row.created_at) : "—"}
                            </Table.Cell>
                            <Table.Cell className="whitespace-nowrap text-right">
                              <div className="flex items-center justify-end gap-0.5">
                                <Button
                                  isIconOnly
                                  size="sm"
                                  variant="ghost"
                                  className="size-7 min-w-7 rounded-lg text-muted data-[hover=true]:text-foreground"
                                  aria-label={t("Inspect rule {cidr}", { cidr: row.cidr })}
                                  onPress={() => setPendingEdit(row)}
                                >
                                  <Pencil size={14} />
                                </Button>
                                <span title={readOnlyHint} className="inline-flex">
                                  <Button
                                    isIconOnly
                                    size="sm"
                                    variant="ghost"
                                    className="size-7 min-w-7 rounded-lg text-danger data-[hover=true]:bg-danger-soft"
                                    aria-label={t("Delete rule {cidr}", { cidr: row.cidr })}
                                    onPress={() => {
                                      setDeleteError(null);
                                      setPendingDelete(row);
                                    }}
                                    isDisabled={!canWrite}
                                  >
                                    <Trash2 size={14} />
                                  </Button>
                                </span>
                              </div>
                            </Table.Cell>
                          </Table.Row>
                        );
                      })}
                    </Table.Body>
                  </Table.Content>
                </Table.ScrollContainer>
              </Table>
              <div className="flex flex-wrap items-center justify-between gap-2 border-t border-separator px-5 py-3.5">
                <span className="text-xs text-muted">
                  {t("Showing {first}–{last} of {count} rules", {
                    first: firstShown,
                    last: lastShown,
                    count: filteredRules.length,
                  })}
                </span>
                <div className="flex items-center gap-1">
                  <Button
                    size="sm"
                    variant="ghost"
                    className="h-8 rounded-lg px-2.5 text-xs text-muted data-[hover=true]:text-foreground"
                    isDisabled={currentPage === 0}
                    onPress={() => setPage(Math.max(0, currentPage - 1))}
                  >
                    {t("Previous")}
                  </Button>
                  {pageNumbers.map((index) => (
                    <Button
                      key={index}
                      size="sm"
                      variant="ghost"
                      aria-label={t("Page {page}", { page: index + 1 })}
                      aria-current={currentPage === index ? "page" : undefined}
                      className={
                        currentPage === index
                          ? "size-7 min-w-7 rounded-lg bg-accent p-0 text-xs font-medium text-accent-foreground"
                          : "size-7 min-w-7 rounded-lg p-0 text-xs font-normal text-muted data-[hover=true]:bg-surface-secondary data-[hover=true]:text-foreground"
                      }
                      onPress={() => setPage(index)}
                    >
                      {index + 1}
                    </Button>
                  ))}
                  <Button
                    size="sm"
                    variant="ghost"
                    className="h-8 rounded-lg px-2.5 text-xs text-muted data-[hover=true]:text-foreground"
                    isDisabled={currentPage >= pageCount - 1}
                    onPress={() => setPage(Math.min(pageCount - 1, currentPage + 1))}
                  >
                    {t("Next")}
                  </Button>
                </div>
              </div>
            </>
          )
        ) : observed.loading && !observed.data ? (
          <SkeletonTable rows={6} columns={7} />
        ) : observed.error ? (
          <ErrorNote error={observed.error} />
        ) : filteredObserved.length === 0 ? (
          <Empty title={t("No public addresses")}>
            {publicOnly
              ? "Only loopback/private addresses have been seen. Uncheck Public addresses only to inspect them."
              : "No addresses seen yet."}
          </Empty>
        ) : (
          <Table>
            <Table.ScrollContainer>
              <Table.Content aria-label={t("Observed addresses")} className="min-w-[980px]">
                <Table.Header className="bg-surface-secondary [&_th]:h-10 [&_th]:py-2 [&_th]:text-xs [&_th]:font-normal [&_th]:text-muted [&_th:first-child]:rounded-l-full [&_th:last-child]:rounded-r-full">
                  <Table.Column isRowHeader>{t("IP")}</Table.Column>
                  <Table.Column>{t("Scope")}</Table.Column>
                  <Table.Column>{t("Country")}</Table.Column>
                  <Table.Column>{t("User agent")}</Table.Column>
                  <Table.Column>{t("First seen")}</Table.Column>
                  <Table.Column>{t("Last seen")}</Table.Column>
                  <Table.Column className="text-right">{t("Requests")}</Table.Column>
                  <Table.Column>{t("State")}</Table.Column>
                  <Table.Column className="w-[100px] text-right">{t("Actions")}</Table.Column>
                </Table.Header>
                <Table.Body>
                  {filteredObserved.map((row) => (
                    <Table.Row key={row.ip} id={row.ip}>
                      <Table.Cell>
                        <div className="flex items-center gap-1.5">
                          <span className="font-mono text-[13px] text-foreground">{row.ip}</span>
                          {isInternal(row.ip) ? (
                            <Chip color="default" size="sm" variant="soft">
                              <Chip.Label className="px-0 text-xs">{t("internal")}</Chip.Label>
                            </Chip>
                          ) : null}
                        </div>
                      </Table.Cell>
                      <Table.Cell className="text-xs text-muted">{row.scope}</Table.Cell>
                      <Table.Cell className="text-xs text-muted">{row.country ?? "—"}</Table.Cell>
                      <Table.Cell className="text-muted">
                        <span className="block max-w-[240px] truncate text-xs" title={row.user_agent ?? ""}>
                          {row.user_agent ?? "—"}
                        </span>
                      </Table.Cell>
                      <Table.Cell className="whitespace-nowrap text-xs text-muted">{when(row.first_seen)}</Table.Cell>
                      <Table.Cell className="whitespace-nowrap text-xs text-muted">{when(row.last_seen)}</Table.Cell>
                      <Table.Cell className="text-right tabular-nums text-[13px] text-foreground">{num(row.requests)}</Table.Cell>
                      <Table.Cell>
                        <Chip
                          color={row.blocked ? "danger" : "success"}
                          size="sm"
                          variant="soft"
                          title={row.block_reason ?? undefined}
                        >
                          <Chip.Label className="px-0 text-xs">
                            {row.blocked ? t("blocked") : t("allowed")}
                          </Chip.Label>
                        </Chip>
                      </Table.Cell>
                      <Table.Cell className="text-right">
                        <span className="inline-flex" title={readOnlyHint}>
                          <Button
                            type="button"
                            size="sm"
                            variant="danger-soft"
                            className="h-7 rounded-[10px] px-2.5 text-xs"
                            onPress={() => openNew(row.ip, row.scope, t("Blocked from observations"))}
                            isDisabled={!canWrite}
                          >
                            {t("Block IP")}
                          </Button>
                        </span>
                      </Table.Cell>
                    </Table.Row>
                  ))}
                </Table.Body>
              </Table.Content>
            </Table.ScrollContainer>
          </Table>
        )}
      </Card>

      {pendingEdit ? (
        <Dialog
          title={t("IP rule")}
          lede={pendingEdit.cidr}
          onClose={() => setPendingEdit(null)}
          summary={
            pendingEdit.action === "deny"
              ? t("Block {cidr} on {scope}", { cidr: pendingEdit.cidr, scope: pendingEdit.scope })
              : t("Allow only {cidr} on {scope}", { cidr: pendingEdit.cidr, scope: pendingEdit.scope })
          }
          error={null}
          actions={
            <>
              <Button type="button" variant="secondary" onPress={() => setPendingEdit(null)}>
                {t("Close")}
              </Button>
              <span title={readOnlyHint} className="inline-flex">
                <Button
                  type="button"
                  variant="danger-soft"
                  isDisabled={!canWrite}
                  onPress={() => {
                    setDeleteError(null);
                    setPendingDelete(pendingEdit);
                    setPendingEdit(null);
                  }}
                >
                  {t("Delete rule")}
                </Button>
              </span>
              <span title={readOnlyHint} className="inline-flex">
                <Button
                  type="button"
                  isDisabled={!canWrite || pendingEdit.expired}
                  onPress={() => {
                    void toggle(pendingEdit);
                    setPendingEdit(null);
                  }}
                >
                  {pendingEdit.enabled ? t("Disable rule") : t("Enable rule")}
                </Button>
              </span>
            </>
          }
        >
          <dl className="grid grid-cols-[120px_1fr] gap-x-3 gap-y-2 text-sm">
            <dt className="text-muted">{t("CIDR")}</dt>
            <dd className="m-0 font-mono text-foreground">{pendingEdit.cidr}</dd>
            <dt className="text-muted">{t("Action")}</dt>
            <dd className="m-0 text-foreground">{pendingEdit.action === "deny" ? t("Block") : t("Allow")}</dd>
            <dt className="text-muted">{t("Scope")}</dt>
            <dd className="m-0 text-foreground">{pendingEdit.scope}</dd>
            <dt className="text-muted">{t("Note")}</dt>
            <dd className="m-0 text-foreground">{pendingEdit.note ?? "—"}</dd>
            <dt className="text-muted">{t("State")}</dt>
            <dd className="m-0 text-foreground">
              {pendingEdit.expired ? t("expired") : pendingEdit.enabled ? t("active") : t("disabled")}
            </dd>
            <dt className="text-muted">{t("Expires")}</dt>
            <dd className="m-0 text-foreground">{pendingEdit.expires_at ? when(pendingEdit.expires_at) : t("never")}</dd>
            <dt className="text-muted">{t("Created by")}</dt>
            <dd className="m-0 text-foreground">{pendingEdit.created_by ?? "—"}</dd>
            <dt className="text-muted">{t("Created")}</dt>
            <dd className="m-0 text-foreground">{pendingEdit.created_at ? when(pendingEdit.created_at) : "—"}</dd>
          </dl>
        </Dialog>
      ) : null}

      {open ? (
        <Dialog
          title={t("IP rule")}
          lede="Deny rules block matching addresses. Allow rules make the scope an allowlist; keep at least one address that can reach the console."
          onClose={() => setOpen(false)}
          onSubmit={(event) => {
            event.preventDefault();
            void save();
          }}
          summary={
            form.values.action === "deny"
              ? t("Block {cidr} on {scope}", { cidr: form.values.cidr || t("an address"), scope: form.values.scope })
              : t("Allow only {cidr} on {scope}", { cidr: form.values.cidr || t("an address"), scope: form.values.scope })
          }
          error={form.error}
          actions={
            <>
              <Button type="button" variant="secondary" onPress={() => setOpen(false)}>{t("Cancel")}</Button>
              <Button type="submit" variant="primary" isDisabled={form.busy}>
                {form.busy ? "Saving…" : t("Save rule")}
              </Button>
            </>
          }
        >
          <DialogSection label={t("Rule")} note="applies before authentication">
            <Fields spec={RULE_FIELDS} form={form} />
          </DialogSection>
        </Dialog>
      ) : null}

      {pendingDelete ? (
        <ConfirmDialog
          title={t("Delete IP rule?")}
          lede="The address is treated as if the rule never existed. If this was the only allow rule for its scope, every other address is accepted again."
          confirmLabel="Delete rule"
          busy={deleteBusy}
          error={deleteError}
          summary={t("{action} {cidr} ({scope})", { action: pendingDelete.action === "allow" ? t("Allow") : t("Deny"), cidr: pendingDelete.cidr, scope: pendingDelete.scope })}
          onConfirm={() => void remove(pendingDelete)}
          onClose={() => {
            if (!deleteBusy) setPendingDelete(null);
          }}
        />
      ) : null}
    </>
  );
}
