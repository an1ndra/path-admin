import { useState } from "react";
import { api, send } from "../api";
import { useAsync } from "../useAsync";
import { useI18n } from "../i18n";
import { capabilities } from "../capabilities";
import { num, when } from "../format";
import { Badge, Empty, Panel, SkeletonTable, Updating } from "../components/ui";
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

/** IP allow/deny rules and the addresses that have reached the gateway. */
export function IpAccessPage() {
  const { t } = useI18n();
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
  const [note, setNote] = useState<string | null>(null);
  const [pendingDelete, setPendingDelete] = useState<IpRuleRow | null>(null);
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
      setNote(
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
      setNote(`${row.cidr} ${row.enabled ? t("disabled") : t("enabled")}.`);
      await rules.reload();
    } catch (e) {
      setNote(e instanceof Error ? e.message : "Failed");
    }
  }

  async function remove(row: IpRuleRow) {
    setDeleteBusy(true);
    setDeleteError(null);
    try {
      await send("DELETE", `/admin/ip-rules/${row.id}`);
      setNote(t("{cidr} deleted.", { cidr: row.cidr }));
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

  return (
    <>
      <header className="page-head page-head-titled">
        <div className="page-head-titles">
          <h1>{t("IP access")}</h1>
          <p className="page-sub">
            {t(
              "Deny wins. An allow rule turns its scope into an allowlist, so add one only when you are ready to block every other address. Rules are checked before a key or admin token.",
            )}
          </p>
        </div>
        <button
          type="button"
          className="primary"
          onClick={() => openNew()}
          disabled={!canWrite}
          title={readOnlyHint}
        >
          {t("Add rule")}
        </button>
      </header>
      {!canWrite ? (
        <p className="note" role="note">This token is read-only. Adding, enabling and deleting rules are disabled.</p>
      ) : null}
      {note ? <p className="note">{note}</p> : null}

      <Panel
        title={t("Rules")}
        hint={ruleRows.length === 1 ? t("{count} rule", { count: ruleRows.length }) : t("{count} rules", { count: ruleRows.length })}
        actions={rules.loading && rules.data ? <Updating label={t("Refreshing rules…")} /> : undefined}
      >
        {rules.loading && !rules.data ? (
          <SkeletonTable rows={4} columns={7} />
        ) : rules.error ? (
          <ErrorNote error={rules.error} />
        ) : ruleRows.length === 0 ? (
          <Empty title={t("No IP rules")}>
            {t(
              "The gateway currently accepts every address that can reach it, subject to the usual auth and rate limits.",
            )}
          </Empty>
        ) : (
          <table className="rc-table">
            <thead>
              <tr>
                <th>{t("CIDR")}</th>
                <th className="page-col-wide">{t("Scope")}</th>
                <th>{t("Action")}</th>
                <th className="page-col-mid">{t("Note")}</th>
                <th>{t("State")}</th>
                <th className="page-col-wide">{t("Expires")}</th>
                <th className="page-col-wide">{t("Created by")}</th>
                <th />
              </tr>
            </thead>
            <tbody>
              {ruleRows.map((row) => (
                <tr key={row.id}>
                  <td className="mono page-trunc" title={row.cidr} data-label={t("CIDR")}>{row.cidr}</td>
                  <td className="page-col-wide" data-label={t("Scope")}><Badge tone="neutral">{row.scope}</Badge></td>
                  <td data-label={t("Action")}><Badge tone={row.action === "deny" ? "bad" : "good"}>{row.action}</Badge></td>
                  <td className="muted page-col-mid" data-label={t("Note")}>{row.note ?? "—"}</td>
                  <td data-label={t("State")}>
                    <Badge tone={row.expired ? "neutral" : row.enabled ? "good" : "neutral"} dot>
                      {row.expired ? "expired" : row.enabled ? "active" : t("disabled")}
                    </Badge>
                  </td>
                  <td className="muted page-col-wide" data-label={t("Expires")}>{row.expires_at ? when(row.expires_at) : "never"}</td>
                  <td className="muted page-col-wide" data-label={t("Created by")}>{row.created_by ?? "—"}</td>
                  <td className="actions">
                    <button
                      type="button"
                      className="ghost"
                      onClick={() => toggle(row)}
                      disabled={!canWrite || row.expired}
                      title={readOnlyHint}
                    >
                      {row.enabled ? t("Disable") : t("Enable")}
                    </button>
                    <button
                      type="button"
                      className="danger"
                      onClick={() => {
                        setDeleteError(null);
                        setPendingDelete(row);
                      }}
                      disabled={!canWrite}
                      title={readOnlyHint}
                    >
                      Delete
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </Panel>

      <div className="page-toolbar">
        <label className="toolbar-check">
          <input
            type="checkbox"
            checked={publicOnly}
            onChange={(e) => setPublicOnly(e.target.checked)}
          />
          {t("Public addresses only")}
        </label>
        <span className="muted">
          {t("Loopback, private (10/8, 172.16/12, 192.168/16) and container addresses are hidden.")}
        </span>
      </div>

      <Panel
        title={t("Observed addresses")}
        hint={t("{count} shown", { count: observedRows.length })}
        actions={observed.loading && observed.data ? <Updating label={t("Refreshing addresses…")} /> : undefined}
      >
        {observed.loading && !observed.data ? (
          <SkeletonTable rows={6} columns={7} />
        ) : observed.error ? (
          <ErrorNote error={observed.error} />
        ) : observedRows.length === 0 ? (
          <Empty title={t("No public addresses")}>
            {publicOnly
              ? "Only loopback/private addresses have been seen. Uncheck Public addresses only to inspect them."
              : "No addresses seen yet."}
          </Empty>
        ) : (
          <table className="rc-table">
            <thead>
              <tr>
                <th>{t("IP")}</th>
                <th>{t("Scope")}</th>
                <th className="page-col-mid">{t("Country")}</th>
                <th className="page-col-wide">{t("User agent")}</th>
                <th className="page-col-wide">{t("First seen")}</th>
                <th className="page-col-mid">{t("Last seen")}</th>
                <th className="right page-col-wide">{t("Requests")}</th>
                <th>{t("State")}</th>
                <th />
              </tr>
            </thead>
            <tbody>
              {observedRows.map((row) => (
                <tr key={row.ip}>
                  <td className="mono" data-label={t("IP")}>
                    {row.ip}
                    {isInternal(row.ip) ? <Badge tone="neutral">internal</Badge> : null}
                  </td>
                  <td data-label={t("Scope")}><Badge tone="neutral">{row.scope}</Badge></td>
                  <td className="page-col-mid" data-label={t("Country")}>{row.country ?? "—"}</td>
                  <td className="muted page-trunc page-col-wide" title={row.user_agent ?? ""} data-label={t("User agent")}>
                    {row.user_agent ?? "—"}
                  </td>
                  <td className="muted page-col-wide" data-label={t("First seen")}>{when(row.first_seen)}</td>
                  <td className="muted page-col-mid" data-label={t("Last seen")}>{when(row.last_seen)}</td>
                  <td className="right page-col-wide" data-label={t("Requests")}>{num(row.requests)}</td>
                  <td data-label={t("State")}>
                    <Badge tone={row.blocked ? "bad" : "good"} title={row.block_reason ?? undefined}>
                      {row.blocked ? "blocked" : "allowed"}
                    </Badge>
                  </td>
                  <td className="actions">
                    <button
                      type="button"
                      className="danger"
                      onClick={() => openNew(row.ip, row.scope, t("Blocked from observations"))}
                      disabled={!canWrite}
                      title={readOnlyHint}
                    >
                      {t("Block IP")}
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </Panel>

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
              <button type="button" className="dlg-secondary" onClick={() => setOpen(false)}>{t("Cancel")}</button>
              <button type="submit" className="dlg-primary" disabled={form.busy}>
                {form.busy ? "Saving…" : t("Save rule")}
              </button>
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
