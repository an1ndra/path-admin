import { useState } from "react";
import { Link } from "@tanstack/react-router";
import { api, send } from "../api";
import { useAsync } from "../useAsync";
import { useI18n } from "../i18n";
import { useToast } from "../components/Toast";
import { capabilities } from "../capabilities";
import { num, usd, when } from "../format";
import { creditRatio } from "../lib/dashboard";
import { Empty, SkeletonTable, Updating } from "../components/ui";
import {
  Button,
  Card,
  Checkbox,
  Chip,
  Description,
  FieldError,
  Input,
  InputGroup,
  Label,
  Table,
  TextField,
} from "@heroui/react";
import { BanKey, CircleDollarIcon, Copy as CopyIcon, Pencil } from "../components/icons";
import { downloadCsv, stampedName, toCsv } from "../lib/csv";
import { ErrorNote } from "../components/ErrorNote";
import { ConfirmDialog } from "../components/ConfirmDialog";
import {
  Fields,
  focusFirstError,
  toPayload,
  useForm,
  type FieldSpec,
} from "../components/form";
import { Dialog, DialogSection } from "../components/Dialog";
import { Secret } from "../components/Secret";
import type { KeyRow } from "../types";

const IDENTITY: FieldSpec[] = [
  {
    name: "name",
    label: "Name",
    required: true,
    wide: true,
    placeholder: "checkout-service",
    hint: "shown in usage and budget alerts",
  },
  {
    name: "allowed_models",
    label: "Allowed models",
    wide: true,
    placeholder: "gpt-4o-mini, claude-*, cheap",
    hint: "comma separated ids, aliases or globs — blank allows every model",
  },
  {
    name: "allowed_ips",
    label: "Allowed IPs",
    wide: true,
    placeholder: "203.0.113.0/24, 198.51.100.7",
    hint: "comma separated IPs or CIDRs — blank allows any address",
  },
];

/** Money caps. Two tracks, four fields: two full rows, no orphan cell. */
const BUDGETS: FieldSpec[] = [
  {
    name: "credit_limit_usd",
    label: "Total credit limit",
    type: "number",
    suffix: "USD",
    placeholder: "unlimited",
    hint: "lifetime spend cap for this key",
  },
  {
    name: "daily_limit_usd",
    label: "Daily spend limit",
    type: "number",
    suffix: "USD",
    placeholder: "unlimited",
    hint: "resets every 24 hours",
  },
  {
    name: "monthly_limit_usd",
    label: "Monthly spend limit",
    type: "number",
    suffix: "USD",
    placeholder: "unlimited",
    hint: "resets on the 1st",
  },
  {
    name: "end_user_daily_limit_usd",
    label: "Per end user, per day",
    type: "number",
    suffix: "USD",
    placeholder: "unlimited",
    hint: "requires an end-user id on requests",
  },
];

/** Three tracks, three fields: exactly one row. */
const LIMITS: FieldSpec[] = [
  {
    name: "rpm_limit",
    label: "Requests per minute",
    type: "number",
    inputMode: "numeric",
    placeholder: "gateway default",
    hint: "blank uses the gateway value",
  },
  {
    name: "max_concurrent_requests",
    label: "Concurrent requests",
    type: "number",
    inputMode: "numeric",
    placeholder: "no cap",
    hint: "in flight at once",
  },
  {
    name: "max_output_tokens",
    label: "Max output tokens",
    type: "number",
    inputMode: "numeric",
    suffix: "tokens",
    placeholder: "no cap",
    hint: "clamps max_tokens",
  },
];

const SPEC: FieldSpec[] = [...IDENTITY, ...BUDGETS, ...LIMITS];

const PAGE_SIZE = 8;

/** The form values for an existing key, used by both Edit and Copy. */
function keyValues(row: KeyRow, name: string): Record<string, string> {
  const text = (value: number | string | null | undefined) =>
    value === null || value === undefined ? "" : String(value);
  return {
    name,
    allowed_models: row.allowed_models ?? "",
    allowed_ips: row.allowed_ips ?? "",
    credit_limit_usd: text(row.credit_limit_usd),
    daily_limit_usd: text(row.daily_limit_usd),
    monthly_limit_usd: text(row.monthly_limit_usd),
    end_user_daily_limit_usd: text(row.end_user_daily_limit_usd),
    rpm_limit: text(row.rpm_limit),
    max_concurrent_requests: text(row.max_concurrent_requests),
    max_output_tokens: text(row.max_output_tokens),
  };
}

function createdLabel(iso: string | null | undefined): string {
  if (!iso) return "—";
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return "—";
  return date.toLocaleDateString("en-GB", { day: "2-digit", month: "short", year: "numeric" });
}

export function KeysPage() {
  const { t } = useI18n();
  const toast = useToast();
  const keys = useAsync((signal) => api<KeyRow[]>("/admin/keys", { signal }), [], "admin:keys");
  const caps = useAsync(capabilities, [], "admin:capabilities");
  const canWrite = caps.data?.can_write !== false;
  const readOnlyHint = canWrite ? undefined : t("This token is read-only");
  const form = useForm({});
  const editForm = useForm({});
  const [creating, setCreating] = useState(false);
  const [editing, setEditing] = useState<KeyRow | null>(null);
  const [topUp, setTopUp] = useState<KeyRow | null>(null);
  const [amount, setAmount] = useState("10");
  const [amountError, setAmountError] = useState<string | null>(null);
  const [topUpError, setTopUpError] = useState<unknown>(null);
    const [issued, setIssued] = useState<string | null>(null);
  const [pendingRevoke, setPendingRevoke] = useState<KeyRow | "bulk" | null>(null);
  const [revokeBusy, setRevokeBusy] = useState(false);
  const [revokeError, setRevokeError] = useState<unknown>(null);
  const [selected, setSelected] = useState<Set<number>>(() => new Set());
  const [filter, setFilter] = useState<"all" | "active" | "revoked">(() => {
    const stored = localStorage.getItem("path.admin.keys.filter");
    return stored === "active" || stored === "revoked" ? stored : "all";
  });
  const [query, setQuery] = useState("");
  const [page, setPage] = useState(0);

  async function create() {
    if (!form.validate(SPEC)) {
      focusFirstError();
      return;
    }

    form.setBusy(true);
    form.setError(null);
    try {
      const payload = toPayload(SPEC, form.values);
      const created = await send<{ key: string }>("POST", "/admin/keys", payload);
      setIssued(created.key);
      setCreating(false);
      form.reset({});
      toast.success("Key created. Copy it now — it is shown once.");
      await keys.reload();
    } catch (e) {
      form.setError(e);
    } finally {
      form.setBusy(false);
    }
  }

  function openTopUp(row: KeyRow) {
    setTopUp(row);
    setAmount("10");
    setAmountError(null);
    setTopUpError(null);
  }

  async function topUpKey() {
    if (!topUp) return;
    const value = Number(amount.trim());
    if (amount.trim() === "" || !Number.isFinite(value) || value <= 0) {
      setAmountError("Enter an amount greater than zero.");
      focusFirstError();
      return;
    }

    setTopUpError(null);
    try {
      await send("POST", `/admin/keys/${topUp.id}/topup`, { amount_usd: Number(amount) });
      toast.success(t("Topped up {name} by {amount}.", { name: topUp.name, amount: usd(Number(amount)) }));
      setTopUp(null);
      await keys.reload();
    } catch (e) {
      setTopUpError(e);
    }
  }

  function exportCsv() {
    const csv = toCsv<KeyRow>(
      [
        { key: "name", header: t("Name"), value: (row) => row.name },
        { key: "secret", header: t("Secret"), value: (row) => row.masked_key ?? row.prefix ?? row.key_prefix ?? "" },
        { key: "created", header: t("Created"), value: (row) => row.created_at ?? "" },
        { key: "credit", header: t("Credit"), value: (row) => row.credit_limit_usd ?? "" },
        { key: "used", header: t("Used"), value: (row) => row.used_usd ?? "" },
        { key: "daily", header: t("Daily"), value: (row) => row.daily_limit_usd ?? "" },
        { key: "monthly", header: t("Monthly"), value: (row) => row.monthly_limit_usd ?? "" },
        { key: "end_user", header: t("End user/day"), value: (row) => row.end_user_daily_limit_usd ?? "" },
        { key: "rpm", header: t("RPM"), value: (row) => row.rpm_limit ?? "" },
        { key: "status", header: t("State"), value: (row) => (row.enabled ? "active" : "revoked") },
      ],
      rows,
    );
    downloadCsv(stampedName("client-keys"), csv);
  }

  async function copySecret(row: KeyRow) {
    const value = row.masked_key ?? row.prefix ?? row.key_prefix ?? "";
    if (!value) return;
    try {
      await navigator.clipboard.writeText(value);
      toast.success(t("Copied"));
    } catch {
      toast.error(t("Copy failed"));
    }
  }

  /** One dialog for a single key and for the bulk selection. */
  async function confirmRevoke() {
    if (!pendingRevoke) return;
    const targets =
      pendingRevoke === "bulk"
        ? allRows.filter((row) => selected.has(row.id) && row.enabled)
        : [pendingRevoke];
    if (targets.length === 0) {
      setPendingRevoke(null);
      return;
    }
    setRevokeBusy(true);
    setRevokeError(null);
    const failed: string[] = [];
    try {
      for (const row of targets) {
        try {
          await send("POST", `/admin/keys/${row.id}/revoke`);
        } catch (e) {
          failed.push(`${row.name}: ${e instanceof Error ? e.message : String(e)}`);
        }
      }
      toast.success(
        failed.length === 0
          ? `${targets.length} key${targets.length === 1 ? "" : "s"} revoked.`
          : t("Revoked {done} of {total}. {failed} failed.", { done: targets.length - failed.length, total: targets.length, failed: failed.length }),
      );
      if (failed.length > 0) setRevokeError(failed.join("\n"));
      else {
        setPendingRevoke(null);
        setSelected(new Set());
      }
      await keys.reload();
    } finally {
      setRevokeBusy(false);
    }
  }

  /** Copy a key's configuration into the create dialog, so a limit change does not
   * require revoking the old key first. The secret is always newly issued. */
  function duplicate(row: KeyRow) {
    form.reset(keyValues(row, `${row.name} copy`));
    setIssued(null);
    setCreating(true);
  }

  /** PATCH applies only the fields it receives; numbers left blank keep their value. */
  function openEdit(row: KeyRow) {
    editForm.reset(keyValues(row, row.name));
    setEditing(row);
  }

  async function saveEdit() {
    if (!editing) return;
    if (!editForm.validate(SPEC)) {
      focusFirstError();
      return;
    }
    editForm.setBusy(true);
    editForm.setError(null);
    try {
      const payload = toPayload(SPEC, editForm.values);
      // The text fields are prefilled with the current value, so an empty box means
      // "clear it". toPayload drops blanks; put them back explicitly.
      if (!editForm.values.allowed_models?.trim()) payload.allowed_models = "";
      if (!editForm.values.allowed_ips?.trim()) payload.allowed_ips = "";
      await send("PATCH", `/admin/keys/${editing.id}`, payload);
      toast.success(t("Updated {name}.", { name: editForm.values.name?.trim() || editing.name }));
      await keys.reload();
      setEditing(null);
    } catch (e) {
      editForm.setError(e);
    } finally {
      editForm.setBusy(false);
    }
  }

  const allRows = keys.data ?? [];
  const activeRows = allRows.filter((key) => key.enabled);
  const revokedRows = allRows.filter((key) => !key.enabled);
  const activeCount = activeRows.length;
  const revokedCount = revokedRows.length;
  const needle = query.trim().toLowerCase();
  const rows = allRows.filter((key) => {
    if (filter === "active" && !key.enabled) return false;
    if (filter === "revoked" && key.enabled) return false;
    if (!needle) return true;
    return `${key.name} ${key.masked_key ?? ""} ${key.prefix ?? ""} ${key.key_prefix ?? ""} ${key.allowed_models ?? ""}`
      .toLowerCase()
      .includes(needle);
  });
  const pageCount = Math.max(1, Math.ceil(rows.length / PAGE_SIZE));
  const currentPage = Math.min(page, pageCount - 1);
  const pagedRows = rows.slice(currentPage * PAGE_SIZE, (currentPage + 1) * PAGE_SIZE);

  const totalSpend = allRows.reduce((sum, key) => {
    const value = Number(key.used_usd ?? 0);
    return sum + (Number.isFinite(value) ? value : 0);
  }, 0);
  const cappedActiveRows = activeRows.filter((key) => {
    if (key.credit_limit_usd === null || key.credit_limit_usd === undefined || key.credit_limit_usd === "") {
      return false;
    }
    const cap = Number(key.credit_limit_usd);
    return Number.isFinite(cap) && cap > 0;
  });
  const creditsAtRisk = cappedActiveRows.reduce((sum, key) => {
    const cap = Number(key.credit_limit_usd);
    const used = Number(key.used_usd ?? 0);
    if (!Number.isFinite(cap) || cap <= 0) return sum;
    return sum + Math.max(0, cap - (Number.isFinite(used) ? used : 0));
  }, 0);

  function chooseFilter(next: "all" | "active" | "revoked") {
    localStorage.setItem("path.admin.keys.filter", next);
    setFilter(next);
    setPage(0);
  }

  function showAllKeys() {
    localStorage.setItem("path.admin.keys.filter", "all");
    setFilter("all");
    setQuery("");
    setPage(0);
  }

  const selectable = rows.filter((key) => key.enabled);
  const allSelected = selectable.length > 0 && selectable.every((key) => selected.has(key.id));
  function toggleAll() {
    setSelected((current) => {
      const next = new Set(current);
      if (allSelected) selectable.forEach((key) => next.delete(key.id));
      else selectable.forEach((key) => next.add(key.id));
      return next;
    });
  }
  function toggleOne(id: number) {
    setSelected((current) => {
      const next = new Set(current);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }

  const keyName = form.values.name?.trim() ?? "";
  const credit = form.values.credit_limit_usd?.trim() ?? "";
  const rpm = form.values.rpm_limit?.trim() ?? "";
  const keySummary = keyName
    ? `${keyName} · ${credit ? `${usd(Number(credit))} credit cap` : "no credit cap"}${
        rpm ? ` · ${rpm} requests/min` : ""
      }${form.values.allowed_models?.trim() ? " · model allowlist" : ""}`
    : t("Name the key to create it.");

  const topUpAmount = Number(amount.trim());
  const topUpValid = amount.trim() !== "" && Number.isFinite(topUpAmount) && topUpAmount > 0;
  const topUpSummary = topUp
    ? topUpValid
      ? `+${usd(topUpAmount)} → ${topUp.name}${
          topUp.credit_limit_usd != null ? ` · credit cap ${usd(topUp.credit_limit_usd)}` : " · no credit cap"
        }`
      : t("Enter the credit to add.")
    : "";

  const totalAllocated = allRows.reduce((sum, key) => {
    const cap = Number(key.credit_limit_usd);
    return sum + (Number.isFinite(cap) && cap > 0 ? cap : 0);
  }, 0);
  const activeWithSpend = activeRows.filter((key) => Number(key.used_usd ?? 0) > 0).length;
  const nearCapCount = cappedActiveRows.filter((key) => {
    const cap = Number(key.credit_limit_usd);
    const used = Number(key.used_usd ?? 0);
    return Number.isFinite(cap) && cap > 0 && used / cap >= 0.8;
  }).length;
  const firstRow = rows.length === 0 ? 0 : currentPage * PAGE_SIZE + 1;
  const lastRow = Math.min(rows.length, (currentPage + 1) * PAGE_SIZE);
  const pageNumbers = Array.from({ length: pageCount }, (_, index) => index);

  return (
    <>
      <header className="mb-4 flex flex-wrap items-start justify-between gap-3">
        <div className="flex min-w-0 flex-col gap-1.5">
          <h1 className="m-0 text-[28px] font-medium leading-tight  text-foreground">
            {t("Client keys")}
          </h1>
          <p className="m-0 max-w-[74ch] text-[13px] leading-relaxed text-muted">
            {t("Issue, rotate and revoke API keys. Credit limits are enforced on every request.")}
          </p>
        </div>
        <div className="ml-auto flex flex-wrap items-center gap-2">
          <span className="inline-flex" title={readOnlyHint}>
            <Button
              type="button"
              className="h-9 rounded-[10px] px-4 text-[13px] font-medium"
              onPress={() => {
                form.reset({});
                setIssued(null);
                setCreating(true);
              }}
              isDisabled={!canWrite}
            >
              {t("Create key")}
            </Button>
          </span>
          <Button
            type="button"
            variant="secondary"
            className="h-9 rounded-[10px] border border-separator bg-surface px-4 text-[13px] font-normal text-foreground"
            onPress={exportCsv}
          >
            {t("Export CSV")}
          </Button>
        </div>
      </header>
      {!canWrite ? (
        <p
          className="mb-4 rounded-xl border border-warning/30 bg-warning-soft px-3 py-2 text-sm text-warning-soft-foreground"
          role="note"
        >
          This token is read-only. Creating keys, topping up and revoking are disabled.
        </p>
      ) : null}
      {issued ? (
        <div className="mb-4 rounded-xl border border-accent/30 bg-accent-soft px-3 py-2 text-sm">
          <Secret value={issued} label={t("client key")} />
        </div>
      ) : null}
      <div className="mb-5 grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <Card className="gap-1.5 rounded-2xl border border-separator bg-surface p-4 shadow-surface">
          <span className="text-xs   text-muted">{t("Active keys")}</span>
          <span className="text-[22px] font-medium leading-7  text-foreground">
            {num(activeCount)}
          </span>
          <span className="text-xs leading-4 text-muted">
            {t("{count} with spend this week", { count: activeWithSpend })}
          </span>
        </Card>
        <Card className="gap-1.5 rounded-2xl border border-separator bg-surface p-4 shadow-surface">
          <span className="text-xs   text-muted">{t("Revoked")}</span>
          <span className="text-[22px] font-medium leading-7  text-foreground">
            {num(revokedCount)}
          </span>
          <span className="text-xs leading-4 text-muted">{t("permanent · cannot be undone")}</span>
        </Card>
        <Card className="gap-1.5 rounded-2xl border border-separator bg-surface p-4 shadow-surface">
          <span className="text-xs   text-muted">{t("Spend this month")}</span>
          <span className="text-[22px] font-medium leading-7  text-foreground">
            {usd(totalSpend)}
          </span>
          <span className="text-xs leading-4 text-muted">
            {t("of {amount} allocated", { amount: usd(totalAllocated) })}
          </span>
        </Card>
        <Card className="gap-1.5 rounded-2xl border border-separator bg-surface p-4 shadow-surface">
          <span className="text-xs   text-muted">{t("Credits at risk")}</span>
          <span className="text-[22px] font-medium leading-7  text-foreground">
            {usd(creditsAtRisk)}
          </span>
          <span className="text-xs leading-4 text-muted">
            {nearCapCount > 0
              ? t("{count} keys above 80% cap", { count: nearCapCount })
              : t("no capped active keys")}
          </span>
        </Card>
      </div>
      {selected.size > 0 ? (
        <div
          className="mb-3 flex flex-wrap items-center gap-2 rounded-xl border border-accent/30 bg-accent-soft px-3 py-2"
          role="status"
        >
          <span className="text-sm font-medium text-accent-soft-foreground">
            {selected.size} selected
          </span>
          <Button size="sm" variant="ghost" onPress={() => setSelected(new Set())}>
            Clear selection
          </Button>
          <span className="flex-1" />
          {canWrite ? (
            <Button
              size="sm"
              variant="danger"
              onPress={() => {
                setRevokeError(null);
                setPendingRevoke("bulk");
              }}
            >
              Revoke selected
            </Button>
          ) : null}
        </div>
      ) : null}
      <Card className="gap-0 overflow-hidden rounded-2xl border border-separator bg-surface p-0 text-foreground shadow-surface">
        <div className="flex flex-wrap items-center gap-2.5 px-5 pb-3.5 pt-5">
          <Input
            type="search"
            variant="secondary"
            className="h-9 w-[268px] max-w-full rounded-xl text-[13px]"
            value={query}
            placeholder={t("Search keys")}
            aria-label={t("Search keys")}
            onChange={(e) => {
              setQuery(e.target.value);
              setPage(0);
            }}
          />
          <div
            className="inline-flex h-9 items-center gap-0.5 rounded-xl bg-default-soft p-1"
            role="group"
            aria-label={t("Filter by state")}
          >
            {(
              [
                ["all", `${t("All")} ${allRows.length}`],
                ["active", `${t("Active")} ${activeCount}`],
                ["revoked", `${t("Revoked")} ${revokedCount}`],
              ] as const
            ).map(([id, label]) => (
              <Button
                key={id}
                type="button"
                size="sm"
                variant={filter === id ? "primary" : "ghost"}
                aria-pressed={filter === id}
                className={
                  filter === id
                    ? "h-7 min-w-0 rounded-lg bg-accent px-3 text-xs font-medium text-accent-foreground"
                    : "h-7 min-w-0 rounded-lg px-3 text-xs font-normal text-muted data-[hover=true]:bg-surface-secondary data-[hover=true]:text-foreground"
                }
                onPress={() => chooseFilter(id)}
              >
                {label}
              </Button>
            ))}
          </div>
          <div className="ml-auto flex items-center gap-2 text-right text-xs text-muted">
            {keys.loading && keys.data ? <Updating label={t("Refreshing keys…")} /> : null}
            <span>
              {rows.length} {t("keys")} · {t("sorted by credit burn")}
            </span>
          </div>
        </div>
        {keys.loading && !keys.data ? (
          <SkeletonTable rows={5} columns={8} />
        ) : keys.error ? (
          <ErrorNote error={keys.error} />
        ) : allRows.length === 0 ? (
          <Empty title={t("No keys yet.")} />
        ) : rows.length === 0 ? (
          <Empty
            title={needle ? t("No keys match your search") : t("No {filter} keys", { filter })}
            action={
              <Button type="button" variant="ghost" onPress={showAllKeys}>
                {t("Show all keys")}
              </Button>
            }
          >
            {needle ? t("Try a different name or clear the search.") : undefined}
          </Empty>
        ) : (
          <div className="pb-1">
            <Table>
              <Table.ScrollContainer>
                <Table.Content aria-label={t("Client keys")} className="min-w-[1080px]">
                  <Table.Header className="bg-surface-secondary [&_th]:h-10 [&_th]:py-2 [&_th]:text-xs [&_th]:font-normal [&_th]:text-muted [&_th:first-child]:rounded-l-full [&_th:last-child]:rounded-r-full">
                    <Table.Column className="w-9 pe-0">
                      <Checkbox
                        slot="selection"
                        aria-label={t("Select all active keys")}
                        isSelected={allSelected}
                        onChange={toggleAll}
                        isDisabled={selectable.length === 0}
                        variant="secondary"
                      >
                        <Checkbox.Content>
                          <Checkbox.Control>
                            <Checkbox.Indicator />
                          </Checkbox.Control>
                        </Checkbox.Content>
                      </Checkbox>
                    </Table.Column>
                    <Table.Column isRowHeader>{t("Name")}</Table.Column>
                    <Table.Column>{t("Secret")}</Table.Column>
                    <Table.Column>{t("Credit burn")}</Table.Column>
                    <Table.Column>{t("Limits")}</Table.Column>
                    <Table.Column>{t("Last used")}</Table.Column>
                    <Table.Column>{t("Status")}</Table.Column>
                    <Table.Column className="w-[132px] text-right">{t("Actions")}</Table.Column>
                  </Table.Header>
                  <Table.Body>
                    {pagedRows.map((k) => {
                      const ratio = creditRatio(k.used_usd, k.credit_limit_usd);
                      const hasCap = k.credit_limit_usd !== null && k.credit_limit_usd !== undefined && k.credit_limit_usd !== '' && Number(k.credit_limit_usd) > 0;
                      const masked = k.masked_key ?? k.prefix ?? k.key_prefix ?? "—";
                      return (
                        <Table.Row
                          key={k.id}
                          id={k.id}
                          className={selected.has(k.id) ? "bg-accent-soft" : undefined}
                        >
                          <Table.Cell className="pe-0">
                            <Checkbox
                              slot="selection"
                              aria-label={t("Select {name}", { name: k.name })}
                              isSelected={selected.has(k.id)}
                              onChange={() => toggleOne(k.id)}
                              isDisabled={!k.enabled}
                              variant="secondary"
                            >
                              <Checkbox.Content>
                                <Checkbox.Control>
                                  <Checkbox.Indicator />
                                </Checkbox.Control>
                              </Checkbox.Content>
                            </Checkbox>
                          </Table.Cell>
                          <Table.Cell>
                            <Link
                              to="/usage"
                              search={{ keyId: String(k.id) }}
                              className="block max-w-[170px] truncate text-[13px] font-medium text-foreground hover:text-accent"
                            >
                              {k.name}
                            </Link>
                            <span className="block text-xs leading-4 text-muted">
                              {k.enabled
                                ? `${t("created")} ${createdLabel(k.created_at)}`
                                : `${t("revoked")} ${createdLabel(k.revoked_at ?? k.created_at)}`}
                            </span>
                          </Table.Cell>
                          <Table.Cell>
                            <span className="inline-flex items-center gap-1.5">
                              <span className="font-mono text-xs text-foreground">{masked}</span>
                              <Button
                                isIconOnly
                                size="sm"
                                variant="ghost"
                                className="size-6 min-w-6 rounded-md text-muted data-[hover=true]:text-foreground"
                                aria-label={t("Copy secret for {name}", { name: k.name })}
                                onPress={() => void copySecret(k)}
                              >
                                <CopyIcon size={13} />
                              </Button>
                            </span>
                          </Table.Cell>
                          <Table.Cell>
                            {hasCap ? (
                              <div className="w-[152px]">
                                <div className="text-[13px] tabular-nums">
                                  <span className={ratio !== null && ratio >= 1 ? "text-danger" : "text-foreground"}>
                                    {usd(k.used_usd)}
                                  </span>
                                  <span className="text-muted"> / {usd(k.credit_limit_usd)}</span>
                                </div>
                                <span
                                  className="mt-1.5 block h-1.5 w-[128px] overflow-hidden rounded-full bg-default-soft"
                                  role="img"
                                  aria-label={t("{pct}% of credit cap used", { pct: Math.round((ratio ?? 0) * 100) })}
                                >
                                  <span
                                    className={`block h-full rounded-full ${
                                      ratio !== null && ratio >= 1 ? "bg-danger" : "bg-accent"
                                    }`}
                                    style={{ width: `${Math.min(100, Math.max(0, (ratio ?? 0) * 100))}%` }}
                                  />
                                </span>
                              </div>
                            ) : (
                              <div className="text-[13px] leading-5">
                                <div className="text-foreground">{t("unlimited")}</div>
                                <div className="text-xs text-muted">{t("no credit cap")}</div>
                              </div>
                            )}
                          </Table.Cell>
                          <Table.Cell>
                            <span className="whitespace-nowrap text-xs text-muted">
                              {k.rpm_limit
                                ? `${k.rpm_limit} rpm · ${k.max_output_tokens ? `${num(k.max_output_tokens)} out` : t("no cap")}`
                                : t("gateway default")}
                            </span>
                          </Table.Cell>
                          <Table.Cell>
                            <span className="whitespace-nowrap text-xs text-muted">{when(k.last_used_at)}</span>
                          </Table.Cell>
                          <Table.Cell>
                            <Chip color={k.enabled ? "success" : "danger"} variant="soft" size="sm">
                              <Chip.Label className="px-0 text-xs">
                                {k.enabled ? t("Active") : t("Revoked")}
                              </Chip.Label>
                            </Chip>
                          </Table.Cell>
                          <Table.Cell className="whitespace-nowrap text-right">
                            <div className="flex flex-nowrap items-center justify-end gap-0.5">
                              <span className="inline-flex" title={readOnlyHint}>
                                <Button
                                  isIconOnly
                                  size="sm"
                                  variant="ghost"
                                  className="size-7 min-w-7 rounded-lg text-muted data-[hover=true]:text-foreground"
                                  aria-label={t("Edit {name}", { name: k.name })}
                                  onPress={() => openEdit(k)}
                                  isDisabled={!canWrite}
                                >
                                  <Pencil size={15} />
                                </Button>
                              </span>
                              <span className="inline-flex" title={readOnlyHint}>
                                <Button
                                  isIconOnly
                                  size="sm"
                                  variant="ghost"
                                  className="size-7 min-w-7 rounded-lg text-muted data-[hover=true]:text-foreground"
                                  aria-label={t("Top up {name}", { name: k.name })}
                                  onPress={() => openTopUp(k)}
                                  isDisabled={!canWrite}
                                >
                                  <CircleDollarIcon size={15} />
                                </Button>
                              </span>
                              <span
                                className="inline-flex"
                                title={t("Create a new key with the same limits and a fresh secret")}
                              >
                                <Button
                                  isIconOnly
                                  size="sm"
                                  variant="ghost"
                                  className="size-7 min-w-7 rounded-lg text-muted data-[hover=true]:text-foreground"
                                  aria-label={t("Copy {name}", { name: k.name })}
                                  onPress={() => duplicate(k)}
                                  isDisabled={!canWrite}
                                >
                                  <CopyIcon size={15} />
                                </Button>
                              </span>
                              {k.enabled ? (
                                <span className="inline-flex" title={readOnlyHint}>
                                  <Button
                                    isIconOnly
                                    size="sm"
                                    variant="ghost"
                                    className="size-7 min-w-7 rounded-lg text-danger data-[hover=true]:bg-danger-soft"
                                    aria-label={t("Revoke {name}", { name: k.name })}
                                    onPress={() => {
                                      setRevokeError(null);
                                      setPendingRevoke(k);
                                    }}
                                    isDisabled={!canWrite}
                                  >
                                    <BanKey size={15} />
                                  </Button>
                                </span>
                              ) : null}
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
        )}
        {!(keys.loading && !keys.data) && !keys.error && rows.length > 0 ? (
          <div className="flex flex-wrap items-center justify-between gap-2 border-t border-separator px-5 py-3.5">
            <span className="text-xs text-muted">
              {t("Showing {first}–{last} of {count} keys", {
                first: firstRow,
                last: lastRow,
                count: rows.length,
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
              {pageNumbers.length <= 8 ? (
                pageNumbers.map((index) => (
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
                ))
              ) : (
                <span className="px-2 text-xs tabular-nums text-muted">
                  {currentPage + 1} / {pageCount}
                </span>
              )}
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
        ) : null}
      </Card>

      {creating ? (
        <Dialog
          title={t("New client key")}
          lede="Shown once after creation. Budgets and limits are optional; per-key limits apply in addition to the project's."
          onClose={() => setCreating(false)}
          onSubmit={(event) => {
            event.preventDefault();
            void create();
          }}
          summary={keySummary}
          summaryDim={!keyName}
          error={form.error}
          actions={
            <>
              <Button type="button" variant="secondary" onPress={() => setCreating(false)}>
                Cancel
              </Button>
              <Button type="submit" isDisabled={form.busy}>
                {form.busy ? "Creating…" : t("Create key")}
              </Button>
            </>
          }
        >
          <DialogSection label={t("Identity")}>
            <Fields spec={IDENTITY} form={form} />
          </DialogSection>
          <DialogSection label={t("Budget caps")} note="blank means no cap">
            <Fields spec={BUDGETS} form={form} />
          </DialogSection>
          <DialogSection label={t("Rate and size limits")}>
            <Fields spec={LIMITS} form={form} columns={3} />
          </DialogSection>
        </Dialog>
      ) : null}

      {topUp ? (
        <Dialog
          title={t("Top up {name}", { name: topUp.name })}
          lede="Credit is added to the key immediately. Spend history and limits are unchanged."
          onClose={() => setTopUp(null)}
          onSubmit={(event) => {
            event.preventDefault();
            void topUpKey();
          }}
          summary={topUpSummary}
          summaryDim={!topUpValid}
          error={topUpError}
          actions={
            <>
              <Button type="button" variant="secondary" onPress={() => setTopUp(null)}>
                Cancel
              </Button>
              <Button type="submit">Add credit</Button>
            </>
          }
        >
          <DialogSection label={t("Amount")} note={t("current credit cap {cap}", { cap: usd(topUp.credit_limit_usd) })}>
            <TextField
              name="amount"
              className="flex max-w-md flex-col gap-1.5"
              value={amount}
              onChange={(value) => {
                setAmount(value);
                if (amountError) setAmountError(null);
                if (topUpError) setTopUpError(null);
              }}
              isInvalid={Boolean(amountError)}
              isRequired
            >
              <Label htmlFor="topup-amount" className="text-sm font-medium text-foreground">
                Amount to add <span className="text-danger" aria-hidden="true">*</span>
              </Label>
              <InputGroup variant="secondary">
                <InputGroup.Input
                  id="topup-amount"
                  inputMode="decimal"
                  placeholder="10.00"
                  aria-invalid={amountError ? true : undefined}
                  aria-describedby={amountError ? "topup-amount-error" : "topup-amount-hint"}
                  autoComplete="off"
                />
                <InputGroup.Suffix>
                  <span className="text-xs text-muted" aria-hidden="true">
                    USD
                  </span>
                </InputGroup.Suffix>
              </InputGroup>
              {amountError ? (
                <div role="alert">
                  <FieldError id="topup-amount-error" className="text-xs text-danger">
                    {amountError}
                  </FieldError>
                </div>
              ) : (
                <Description id="topup-amount-hint" className="text-xs text-muted">
                  {t("added to the key's available credit")}
                </Description>
              )}
            </TextField>
          </DialogSection>
        </Dialog>
      ) : null}

      {editing ? (
        <Dialog
          title={t("Edit {name}", { name: editing.name })}
          lede="Changes apply on the next request. Leave a number blank to keep its current value; the key's secret does not change."
          onClose={() => setEditing(null)}
          onSubmit={(event) => {
            event.preventDefault();
            void saveEdit();
          }}
          summary={
            editForm.values.name?.trim()
              ? `${editForm.values.name.trim()} · ${editForm.values.credit_limit_usd?.trim() ? `${usd(Number(editForm.values.credit_limit_usd))} credit cap` : "credit cap unchanged"}`
              : t("A name is required.")
          }
          summaryDim={!editForm.values.name?.trim()}
          error={editForm.error}
          actions={
            <>
              <Button type="button" variant="secondary" onPress={() => setEditing(null)}>
                Cancel
              </Button>
              <Button type="submit" isDisabled={editForm.busy}>
                {editForm.busy ? "Saving…" : t("Save changes")}
              </Button>
            </>
          }
        >
          <DialogSection label={t("Identity")}>
            <Fields spec={IDENTITY} form={editForm} />
          </DialogSection>
          <DialogSection label={t("Budget caps")} note="blank keeps the current cap">
            <Fields spec={BUDGETS} form={editForm} />
          </DialogSection>
          <DialogSection label={t("Rate and size limits")} note="blank keeps the current limit">
            <Fields spec={LIMITS} form={editForm} columns={3} />
          </DialogSection>
        </Dialog>
      ) : null}

      {pendingRevoke ? (
        <ConfirmDialog
          title={
            pendingRevoke === "bulk"
              ? (selected.size === 1 ? t("Revoke {count} selected key?", { count: selected.size }) : t("Revoke {count} selected keys?", { count: selected.size }))
              : t("Revoke “{name}”?", { name: pendingRevoke.name })
          }
          lede="Requests using a revoked key start failing immediately. Spend history is kept, but the secret cannot be restored."
          confirmLabel={pendingRevoke === "bulk" ? t("Revoke selected") : t("Revoke key")}
          busy={revokeBusy}
          error={revokeError}
          summary={
            pendingRevoke === "bulk"
              ? (selected.size === 1 ? t("{count} key will stop authenticating.", { count: selected.size }) : t("{count} keys will stop authenticating.", { count: selected.size }))
              : t("{name} will stop authenticating.", { name: pendingRevoke.name })
          }
          onConfirm={() => void confirmRevoke()}
          onClose={() => {
            if (!revokeBusy) setPendingRevoke(null);
          }}
        />
      ) : null}
    </>
  );
}
