import { useState } from "react";
import { Link } from "@tanstack/react-router";
import { api, send } from "../api";
import { useAsync } from "../useAsync";
import { useI18n } from "../i18n";
import { capabilities } from "../capabilities";
import { usd, when } from "../format";
import { creditRatio } from "../lib/dashboard";
import { Badge, Empty, Panel, SkeletonTable, Updating } from "../components/ui";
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

export function KeysPage() {
  const { t } = useI18n();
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
  const [note, setNote] = useState<string | null>(null);
  const [issued, setIssued] = useState<string | null>(null);
  const [pendingRevoke, setPendingRevoke] = useState<KeyRow | "bulk" | null>(null);
  const [revokeBusy, setRevokeBusy] = useState(false);
  const [revokeError, setRevokeError] = useState<unknown>(null);
  const [selected, setSelected] = useState<Set<number>>(() => new Set());
  const [filter, setFilter] = useState<"all" | "active" | "revoked">(() => {
    const stored = localStorage.getItem("path.admin.keys.filter");
    return stored === "active" || stored === "revoked" ? stored : "all";
  });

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
      setNote("Key created. Copy it now — it is shown once.");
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
      setNote(t("Topped up {name} by {amount}.", { name: topUp.name, amount: usd(Number(amount)) }));
      setTopUp(null);
      await keys.reload();
    } catch (e) {
      setTopUpError(e);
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
      setNote(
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
      setNote(t("Updated {name}.", { name: editForm.values.name?.trim() || editing.name }));
      await keys.reload();
      setEditing(null);
    } catch (e) {
      editForm.setError(e);
    } finally {
      editForm.setBusy(false);
    }
  }

  const allRows = keys.data ?? [];
  const rows = filter === "all"
    ? allRows
    : allRows.filter((key) => (filter === "active" ? key.enabled : !key.enabled));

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

  return (
    <>
      <div className="page-head page-head-titled">
        <div className="page-head-titles">
          <h1>{t("Client keys")}</h1>
          <p className="page-sub">
            {t(
              "What applications authenticate with. Each key carries its own budgets, rate limits and model allowlist, in addition to its project's caps.",
            )}
          </p>
        </div>
        <button
          type="button"
          className="primary"
          onClick={() => {
            form.reset({});
            setIssued(null);
            setCreating(true);
          }}
          disabled={!canWrite}
          title={readOnlyHint}
        >
          {t("New key")}
        </button>
      </div>
      {!canWrite ? (
        <p className="note" role="note">
          This token is read-only. Creating keys, topping up and revoking are disabled.
        </p>
      ) : null}
      {note ? <p className="note">{note}</p> : null}
      {issued ? (
        <p className="note">
          <Secret value={issued} label={t("client key")} />
        </p>
      ) : null}
      <div className="page-toolbar">
        <label>{t("Show keys")}<select
            value={filter}
            onChange={(e) => {
              const next = e.target.value as "all" | "active" | "revoked";
              localStorage.setItem("path.admin.keys.filter", next);
              setFilter(next);
            }}
          >
            <option value="all">All ({allRows.length})</option>
            <option value="active">{t("Active ({count})", { count: allRows.filter((k) => k.enabled).length })}</option>
            <option value="revoked">{t("Revoked ({count})", { count: allRows.filter((k) => !k.enabled).length })}</option>
          </select>
        </label>
      </div>
      {selected.size > 0 ? (
        <div className="sel-bar" role="status">
          <span className="sel-count">{selected.size} selected</span>
          <button type="button" className="ghost small" onClick={() => setSelected(new Set())}>
            Clear selection
          </button>
          <span className="sel-spacer" />
          {canWrite ? (
            <button
              type="button"
              className="danger"
              onClick={() => {
                setRevokeError(null);
                setPendingRevoke("bulk");
              }}
            >
              Revoke selected
            </button>
          ) : null}
        </div>
      ) : null}
      <Panel
        title={t("Client keys")}
        hint={t("{count} of {total} keys", { count: rows.length, total: allRows.length })}
        actions={keys.loading && keys.data ? <Updating label={t("Refreshing keys…")} /> : undefined}
      >
        {keys.loading && !keys.data ? (
          <SkeletonTable rows={5} columns={11} />
        ) : keys.error ? (
          <ErrorNote error={keys.error} />
        ) : allRows.length === 0 ? (
          <Empty>{t("No keys yet.")}</Empty>
        ) : rows.length === 0 ? (
          <Empty title={t("No {filter} keys", { filter })}>
            <button type="button" className="ghost" onClick={() => setFilter("all")}>
              Show all keys
            </button>
          </Empty>
        ) : (
          <table className="rc-table">
            <thead>
              <tr>
                <th className="row-check">
                  <input
                    type="checkbox"
                    checked={allSelected}
                    onChange={toggleAll}
                    disabled={selectable.length === 0}
                    aria-label={t("Select all active keys")}
                  />
                </th>
                <th>{t("Name")}</th>
                <th className="page-col-wide">{t("Masked key")}</th>
                <th className="right page-col-wide">{t("Credit")}</th>
                <th className="right">{t("Used")}</th>
                <th className="right page-col-mid">{t("Daily")}</th>
                <th className="right page-col-mid">{t("End user/day")}</th>
                <th className="right page-col-wide">{t("RPM")}</th>
                <th className="page-col-wide">{t("Last used")}</th>
                <th className="page-col-wide">{t("State")}</th>
                <th />
              </tr>
            </thead>
            <tbody>
              {rows.map((k) => {
                const ratio = creditRatio(k.used_usd, k.credit_limit_usd);
                return (
                <tr key={k.id} className={selected.has(k.id) ? "is-selected" : undefined}>
                  <td className="row-check">
                    <input
                      type="checkbox"
                      checked={selected.has(k.id)}
                      onChange={() => toggleOne(k.id)}
                      disabled={!k.enabled}
                      aria-label={t("Select {name}", { name: k.name })}
                    />
                  </td>
                  <td data-label={t("Name")}>
                    <Link to="/usage" search={{ keyId: String(k.id) }} className="link">
                      {k.name}
                    </Link>
                  </td>
                  <td className="muted mono page-col-wide" data-label={t("Masked key")}>{k.masked_key ?? k.prefix ?? "—"}</td>
                  <td className="right page-col-wide" data-label={t("Credit")}>{usd(k.credit_limit_usd)}</td>
                  <td className="right" data-label={t("Used")}>
                    {ratio !== null ? (
                      <span className="budget" title={t("{used} of {cap} credit used", { used: usd(k.used_usd), cap: usd(k.credit_limit_usd) })}>
                        <span className="budget-value">{usd(k.used_usd)}</span>
                        <span
                          className="budget-track"
                          role="img"
                          aria-label={t("{pct}% of credit cap used", { pct: Math.round(ratio * 100) })}
                        >
                          <span
                            className={`budget-fill${ratio >= 1 ? " is-bad" : ratio >= 0.8 ? " is-warn" : ""}`}
                            style={{ width: `${ratio * 100}%` }}
                          />
                        </span>
                        <span className="budget-pct">{Math.round(ratio * 100)}% of cap</span>
                      </span>
                    ) : (
                      usd(k.used_usd)
                    )}
                  </td>
                  <td className="right page-col-mid" data-label={t("Daily")}>{usd(k.daily_limit_usd)}</td>
                  <td className="right page-col-mid" data-label={t("End user/day")}>{usd(k.end_user_daily_limit_usd)}</td>
                  <td className="right page-col-wide" data-label={t("RPM")}>{k.rpm_limit ?? "—"}</td>
                  <td className="muted page-col-wide" data-label={t("Last used")}>{when(k.last_used_at)}</td>
                  <td className="page-col-wide" data-label={t("State")}>
                    <Badge tone={k.enabled ? "good" : "neutral"}>{k.enabled ? "active" : "revoked"}</Badge>
                  </td>
                  <td className="actions">
                    <button
                      type="button"
                      className="ghost"
                      onClick={() => openEdit(k)}
                      disabled={!canWrite}
                      title={readOnlyHint}
                    >
                      Edit
                    </button>
                    <button
                      type="button"
                      className="ghost"
                      onClick={() => openTopUp(k)}
                      disabled={!canWrite}
                      title={readOnlyHint}
                    >
                      Top up
                    </button>
                    <button
                      type="button"
                      className="ghost"
                      onClick={() => duplicate(k)}
                      disabled={!canWrite}
                      title={t("Create a new key with the same limits and a fresh secret")}
                    >
                      Copy
                    </button>
                    {k.enabled ? (
                      <button
                        type="button"
                        className="danger"
                        onClick={() => {
                          setRevokeError(null);
                          setPendingRevoke(k);
                        }}
                        disabled={!canWrite}
                        title={readOnlyHint}
                      >
                        Revoke
                      </button>
                    ) : null}
                  </td>
                </tr>
                );
              })}
            </tbody>
          </table>
        )}
      </Panel>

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
              <button type="button" className="dlg-secondary" onClick={() => setCreating(false)}>
                Cancel
              </button>
              <button type="submit" className="dlg-primary" disabled={form.busy}>
                {form.busy ? "Creating…" : t("Create key")}
              </button>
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
              <button type="button" className="dlg-secondary" onClick={() => setTopUp(null)}>
                Cancel
              </button>
              <button type="submit" className="dlg-primary">
                Add credit
              </button>
            </>
          }
        >
          <DialogSection label={t("Amount")} note={t("current credit cap {cap}", { cap: usd(topUp.credit_limit_usd) })}>
            <div className="dlg-field">
              <label htmlFor="topup-amount">
                Amount to add <em>*</em>
              </label>
              <span className="dlg-number">
                <input
                  id="topup-amount"
                  className="dlg-input"
                  inputMode="decimal"
                  value={amount}
                  placeholder="10.00"
                  aria-invalid={amountError ? true : undefined}
                  aria-describedby={amountError ? "topup-amount-error" : "topup-amount-hint"}
                  onChange={(e) => {
                    setAmount(e.target.value);
                    if (amountError) setAmountError(null);
                    if (topUpError) setTopUpError(null);
                  }}
                  autoComplete="off"
                />
                <span className="suffix" aria-hidden="true">
                  USD
                </span>
              </span>
              {amountError ? (
                <small className="fld-error" id="topup-amount-error" role="alert">
                  {amountError}
                </small>
              ) : (
                <small id="topup-amount-hint">{t("added to the key's available credit")}</small>
              )}
            </div>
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
              <button type="button" className="dlg-secondary" onClick={() => setEditing(null)}>
                Cancel
              </button>
              <button type="submit" className="dlg-primary" disabled={editForm.busy}>
                {editForm.busy ? "Saving…" : t("Save changes")}
              </button>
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
