import { useState } from "react";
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
  const readOnlyHint = canWrite ? undefined : "This token is read-only";
  const [target, setTarget] = useState<EndUserRow | null>(null);
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<string | null>(null);

  const rows = endUsers.data ?? [];

  async function block() {
    if (!target) return;
    setBusy(true);
    setNote(null);
    try {
      await send("POST", "/admin/end-users/block", {
        end_user: target.end_user,
        reason: reason.trim() || null,
      });
      setNote(`${target.end_user} blocked. Its requests now fail with end_user_blocked.`);
      setTarget(null);
      setReason("");
      await endUsers.reload();
    } catch (e) {
      setNote(e instanceof Error ? e.message : "Could not block the end user.");
    } finally {
      setBusy(false);
    }
  }

  async function unblock(row: EndUserRow) {
    setNote(null);
    try {
      await send("DELETE", `/admin/end-users/block?endUser=${encodeURIComponent(row.end_user)}`);
      setNote(`${row.end_user} unblocked.`);
      await endUsers.reload();
    } catch (e) {
      setNote(e instanceof Error ? e.message : "Could not unblock the end user.");
    }
  }

  return (
    <>
      <header className="page-head page-head-titled">
        <div className="page-head-titles">
          <h1>{t("End users")}</h1>
          <p className="page-sub">
            The caller's own customer ids, aggregated from usage. Blocking one refuses every
            request carrying that <code>end_user</code>, whichever key sends it.
          </p>
        </div>
      </header>
      {!canWrite ? (
        <p className="note" role="note">This token is read-only. Blocking and unblocking are disabled.</p>
      ) : null}
      {note ? <p className="note">{note}</p> : null}

      <Panel
        title={t("Attributed end users")}
        hint={`${rows.length} shown · newest spend first`}
        actions={endUsers.loading && endUsers.data ? <Updating label="Refreshing end users…" /> : undefined}
      >
        {endUsers.loading && !endUsers.data ? (
          <SkeletonTable rows={6} columns={6} />
        ) : endUsers.error ? (
          <ErrorNote error={endUsers.error} />
        ) : rows.length === 0 ? (
          <Empty title="No end users yet">
            Send a request with <code>end_user</code> (or the OpenAI <code>user</code> field) to
            attribute spend. The id is stored on the usage row.
          </Empty>
        ) : (
          <table>
            <thead>
              <tr>
                <th>End user</th>
                <th className="right">Requests</th>
                <th className="right">Tokens</th>
                <th className="right">Spend</th>
                <th>Last seen</th>
                <th>State</th>
                <th />
              </tr>
            </thead>
            <tbody>
              {rows.map((row) => (
                <tr key={row.end_user}>
                  <td className="mono">{row.end_user}</td>
                  <td className="right">{num(row.requests)}</td>
                  <td className="right">{num(row.total_tokens)}</td>
                  <td className="right">{usd(row.cost_usd)}</td>
                  <td className="muted">{when(row.last_seen)}</td>
                  <td>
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

      {target ? (
        <Dialog
          title="Block end user"
          lede={`Requests carrying end_user "${target.end_user}" will be refused before reaching a provider. Usage already stored is kept.`}
          onClose={() => setTarget(null)}
          onSubmit={(event) => {
            event.preventDefault();
            void block();
          }}
          summary={reason.trim() ? `Block ${target.end_user} · ${reason.trim()}` : `Block ${target.end_user}`}
          error={null}
          actions={
            <>
              <button type="button" className="dlg-secondary" onClick={() => setTarget(null)}>Cancel</button>
              <button type="submit" className="dlg-primary" disabled={busy}>
                {busy ? "Blocking…" : "Block end user"}
              </button>
            </>
          }
        >
          <DialogSection label="Reason" note="optional; recorded in the audit log">
            <div className="dlg-field">
              <label htmlFor="block-reason">Reason</label>
              <input
                id="block-reason"
                className="dlg-input"
                value={reason}
                placeholder="abuse report, unpaid invoice"
                onChange={(e) => setReason(e.target.value)}
                spellCheck={false}
              />
              <small>Shown in the audit entry, not to the blocked caller.</small>
            </div>
          </DialogSection>
        </Dialog>
      ) : null}
    </>
  );
}
