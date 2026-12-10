import { useState } from "react";
import { Link } from "@tanstack/react-router";
import { api, send } from "../api";
import { useAsync } from "../useAsync";
import { useI18n } from "../i18n";
import { capabilities } from "../capabilities";
import { num, usd, when } from "../format";
import { Badge, Empty, Panel, SkeletonTable, Updating } from "../components/ui";
import { ErrorNote } from "../components/ErrorNote";
import { Dialog, DialogSection } from "../components/Dialog";
import type { EndUserRow } from "../types";

/** End users are the caller's own customer ids, attributed through the end_user field. */
export function EndUsersPage() {
  const { t } = useI18n();
  const endUsers = useAsync(
    () => api<EndUserRow[]>("/admin/end-users?limit=200"),
    [],
    "admin:end-users",
  );
  const caps = useAsync(capabilities, [], "admin:capabilities");
  const canWrite = caps.data?.can_write !== false;
  const readOnlyHint = canWrite ? undefined : t("This token is read-only");
  const [target, setTarget] = useState<EndUserRow | null>(null);
  const [selected, setSelected] = useState<Set<string>>(() => new Set());
  const [bulkOpen, setBulkOpen] = useState(false);
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<string | null>(null);

  const rows = endUsers.data ?? [];

  function toggleOne(id: string) {
    setSelected((current) => {
      const next = new Set(current);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }

  const blockable = rows.filter((row) => !row.blocked);
  const allSelected = blockable.length > 0 && blockable.every((row) => selected.has(row.end_user));
  function toggleAll() {
    setSelected((current) => {
      const next = new Set(current);
      if (allSelected) blockable.forEach((row) => next.delete(row.end_user));
      else blockable.forEach((row) => next.add(row.end_user));
      return next;
    });
  }

  async function block() {
    const ids = target ? [target.end_user] : [...selected];
    if (ids.length === 0) return;
    setBusy(true);
    setNote(null);
    let failed = 0;
    try {
      for (const id of ids) {
        try {
          await send("POST", "/admin/end-users/block", {
            end_user: id,
            reason: reason.trim() || null,
          });
        } catch {
          failed += 1;
        }
      }
      setNote(
        failed === 0
          ? `${ids.length === 1 ? ids[0] : `${ids.length} end users`} blocked. Their requests now fail with end_user_blocked.`
          : t("Blocked {done} of {total}; {failed} failed.", { done: ids.length - failed, total: ids.length, failed }),
      );
      setTarget(null);
      setBulkOpen(false);
      setSelected(new Set());
      setReason("");
      await endUsers.reload();
    } finally {
      setBusy(false);
    }
  }

  async function unblock(row: EndUserRow) {
    setNote(null);
    try {
      await send("DELETE", `/admin/end-users/block?endUser=${encodeURIComponent(row.end_user)}`);
      setNote(t("{name} unblocked.", { name: row.end_user }));
      await endUsers.reload();
    } catch (e) {
      setNote(e instanceof Error ? e.message : t("Could not unblock the end user."));
    }
  }

  return (
    <>
      <header className="page-head page-head-titled">
        <div className="page-head-titles">
          <h1>{t("End users")}</h1>
          <p className="page-sub">
            {t("The caller's own customer ids, aggregated from usage. Blocking one refuses every request carrying that")}{" "}
            <code>end_user</code>
            {t(", whichever key sends it.")}
          </p>
        </div>
      </header>
      {!canWrite ? (
        <p className="note" role="note">This token is read-only. Blocking and unblocking are disabled.</p>
      ) : null}
      {note ? <p className="note">{note}</p> : null}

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
                setReason("");
                setBulkOpen(true);
              }}
            >
              {t("Block selected")}
            </button>
          ) : null}
        </div>
      ) : null}

      <Panel
        title={t("Attributed end users")}
        hint={`${rows.length} ${t("shown")} · ${t("newest spend first")}`}
        actions={endUsers.loading && endUsers.data ? <Updating label={t("Refreshing end users…")} /> : undefined}
      >
        {endUsers.loading && !endUsers.data ? (
          <SkeletonTable rows={6} columns={8} />
        ) : endUsers.error ? (
          <ErrorNote error={endUsers.error} />
        ) : rows.length === 0 ? (
          <Empty title={t("No end users yet")}>
            {t("Send a request with")} <code>end_user</code> {t("(or the OpenAI")} <code>user</code>{" "}
            {t("field) to attribute spend. The id is stored on the usage row.")}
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
                    disabled={blockable.length === 0}
                    aria-label={t("Select all unblocked end users")}
                  />
                </th>
                <th>{t("End user")}</th>
                <th className="right page-col-wide">{t("Requests")}</th>
                <th className="right page-col-mid">{t("Tokens")}</th>
                <th className="right">{t("Spend")}</th>
                <th className="page-col-wide">{t("Last seen")}</th>
                <th>{t("State")}</th>
                <th />
              </tr>
            </thead>
            <tbody>
              {rows.map((row) => (
                <tr key={row.end_user} className={selected.has(row.end_user) ? "is-selected" : undefined}>
                  <td className="row-check">
                    <input
                      type="checkbox"
                      checked={selected.has(row.end_user)}
                      onChange={() => toggleOne(row.end_user)}
                      disabled={row.blocked}
                      aria-label={t("Select {name}", { name: row.end_user })}
                    />
                  </td>
                  <td className="mono page-trunc" title={row.end_user} data-label={t("End user")}>
                    <Link to="/usage" search={{ endUser: row.end_user }} className="link">
                      {row.end_user}
                    </Link>
                  </td>
                  <td className="right page-col-wide" data-label={t("Requests")}>{num(row.requests)}</td>
                  <td className="right page-col-mid" data-label={t("Tokens")}>{num(row.total_tokens)}</td>
                  <td className="right" data-label={t("Spend")}>{usd(row.cost_usd)}</td>
                  <td className="muted page-col-wide" data-label={t("Last seen")}>{when(row.last_seen)}</td>
                  <td data-label={t("State")}>
                    <Badge tone={row.blocked ? "bad" : "good"}>{row.blocked ? "blocked" : "allowed"}</Badge>
                  </td>
                  <td className="actions">
                    {row.blocked ? (
                      <button
                        type="button"
                        className="ghost"
                        onClick={() => unblock(row)}
                        disabled={!canWrite}
                        title={readOnlyHint}
                      >
                        Unblock
                      </button>
                    ) : (
                      <button
                        type="button"
                        className="danger"
                        onClick={() => {
                          setReason("");
                          setTarget(row);
                        }}
                        disabled={!canWrite}
                        title={readOnlyHint}
                      >
                        Block
                      </button>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </Panel>

      {target || bulkOpen ? (
        <Dialog
          title={bulkOpen ? `Block ${selected.size} end users` : t("Block end user")}
          lede={
            bulkOpen
              ? "Requests carrying any of the selected end_user ids will be refused before reaching a provider. Usage already stored is kept."
              : t('Requests carrying end_user "{name}" will be refused before reaching a provider. Usage already stored is kept.', { name: target?.end_user ?? "" })
          }
          onClose={() => {
            setTarget(null);
            setBulkOpen(false);
          }}
          onSubmit={(event) => {
            event.preventDefault();
            void block();
          }}
          summary={
            bulkOpen
              ? `${t("Block {count} end users", { count: selected.size })}${reason.trim() ? ` · ${reason.trim()}` : ""}`
              : reason.trim()
                ? `${t("Block {name}", { name: target?.end_user ?? "" })} · ${reason.trim()}`
                : t("Block {name}", { name: target?.end_user ?? "" })
          }
          error={null}
          actions={
            <>
              <button
                type="button"
                className="dlg-secondary"
                onClick={() => {
                  setTarget(null);
                  setBulkOpen(false);
                }}
              >
                Cancel
              </button>
              <button type="submit" className="dlg-primary" disabled={busy}>
                {busy ? "Blocking…" : bulkOpen ? `Block ${selected.size}` : t("Block end user")}
              </button>
            </>
          }
        >
          <DialogSection label={t("Reason")} note="optional; recorded in the audit log">
            <div className="dlg-field">
              <label htmlFor="block-reason">{t("Reason")}</label>
              <input
                id="block-reason"
                className="dlg-input"
                value={reason}
                placeholder="abuse report, unpaid invoice"
                onChange={(e) => setReason(e.target.value)}
                spellCheck={false}
              />
              <small>{t("Shown in the audit entry, not to the blocked caller.")}</small>
            </div>
          </DialogSection>
        </Dialog>
      ) : null}
    </>
  );
}
