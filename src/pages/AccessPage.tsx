import { useState } from "react";
import { api, send } from "../api";
import { useAsync } from "../useAsync";
import { useI18n } from "../i18n";
import { capabilities } from "../capabilities";
import { useAuth } from "../auth";
import { when } from "../format";
import { Badge, Empty, Panel, SkeletonTable, Updating } from "../components/ui";
import { ErrorNote } from "../components/ErrorNote";
import { Dialog, DialogSection } from "../components/Dialog";
import { ConfirmDialog } from "../components/ConfirmDialog";
import { Secret } from "../components/Secret";
import type { AdminTokenRow, CreatedAdminToken } from "../types";

/**
 * Admin access management. Tokens are per person and carry either read-only or
 * read+write scope; the plaintext is shown exactly once, at creation.
 */
export function AccessPage() {
  const { t } = useI18n();
  const tokens = useAsync((signal) => api<AdminTokenRow[]>("/admin/tokens", { signal }), [], "admin:tokens");
  const caps = useAsync(capabilities, [], "admin:capabilities");
  const { mode } = useAuth();
  const canWrite = caps.data?.can_write !== false;
  const [creating, setCreating] = useState(false);
  const [issued, setIssued] = useState<CreatedAdminToken | null>(null);
  const [note, setNote] = useState<string | null>(null);
  const [pendingRevoke, setPendingRevoke] = useState<AdminTokenRow | null>(null);
  const [revokeBusy, setRevokeBusy] = useState(false);
  const [revokeError, setRevokeError] = useState<unknown>(null);

  const rows = tokens.data ?? [];

  async function revoke(row: AdminTokenRow) {
    setRevokeBusy(true);
    setRevokeError(null);
    try {
      await send("POST", `/admin/tokens/${row.id}/revoke`);
      setNote(t("Revoked {name}.", { name: row.name }));
      setPendingRevoke(null);
      await tokens.reload();
    } catch (e) {
      setRevokeError(e);
    } finally {
      setRevokeBusy(false);
    }
  }

  return (
    <>
      <header className="page-head page-head-titled">
        <div className="page-head-titles">
          <h1>{t("Access")}</h1>
          <p className="page-sub">
            {t(
              "Admin tokens identify people who can read or change this gateway. Give everyone their own token so access is revocable without rotating the bootstrap token.",
            )}
          </p>
        </div>
        <button
          type="button"
          className="primary"
          onClick={() => setCreating(true)}
          disabled={!canWrite}
          title={canWrite ? undefined : t("This token is read-only")}
        >
          {t("Create token")}
        </button>
      </header>

      {!canWrite ? (
        <p className="note page-note" role="note">
          This token is read-only. Creating and revoking admin tokens is disabled.
        </p>
      ) : null}
      {mode === "proxy" ? (
        <p className="note page-note" role="note">
          This console is behind an SSO proxy. Per-user admin tokens are bypassed for
          <code>/admin/**</code>; access is controlled by the proxy's identity and scope settings.
        </p>
      ) : null}
      {note ? (
        <p className="note page-note" role="status">
          {note}
        </p>
      ) : null}

      {issued ? (
        <Panel title={t("New token")} hint={t("shown once")}>
          <div className="settings-body">
            <p className="muted">
              Give this token to <strong>{issued.name}</strong>. It cannot be shown again.
            </p>
            <p className="note">
              <Secret value={issued.token} label={t("admin token")} />
            </p>
          </div>
        </Panel>
      ) : null}

      <Panel
        title={t("Admin tokens")}
        hint={t("read-only tokens can GET but not mutate")}
        actions={tokens.loading && tokens.data ? <Updating label={t("Refreshing tokens…")} /> : undefined}
      >
        {tokens.loading && !tokens.data ? (
          <SkeletonTable rows={4} columns={5} />
        ) : tokens.error ? (
          <ErrorNote error={tokens.error} />
        ) : rows.length === 0 ? (
          <Empty title={t("No admin tokens yet")}>
            {t("Create one token per person. The bootstrap")} <code>GATEWAY_ADMIN_TOKEN</code> {t("is separate and always has full access.")}
          </Empty>
        ) : (
          <table className="page-table rc-table">
            <thead>
              <tr>
                <th scope="col">{t("Name")}</th>
                <th scope="col" className="page-col-mid">{t("Role")}</th>
                <th scope="col">{t("Scopes")}</th>
                <th scope="col" className="page-col-wide">{t("Masked token")}</th>
                <th scope="col">{t("State")}</th>
                <th scope="col" className="page-col-wide">{t("Expires")}</th>
                <th scope="col" className="page-col-wide">{t("Created")}</th>
                <th scope="col" />
              </tr>
            </thead>
            <tbody>
              {rows.map((token) => (
                <tr key={token.id}>
                  <td data-label={t("Name")}>{token.name}</td>
                  <td className="page-col-mid" data-label={t("Role")}><Badge tone="neutral">{token.role ?? (token.scopes.includes("write") ? "admin" : "viewer")}</Badge></td>
                  <td data-label={t("Scopes")}>
                    <Badge tone={token.scopes.includes("write") ? "info" : "neutral"}>
                      {token.scopes}
                    </Badge>
                  </td>
                  <td className="muted mono page-col-wide" data-label={t("Masked token")}>{token.masked_token}</td>
                  <td data-label={t("State")}>
                    <Badge tone={token.expired ? "neutral" : token.enabled ? "good" : "neutral"}>
                      {token.expired ? "expired" : token.enabled ? "active" : "revoked"}
                    </Badge>
                  </td>
                  <td className="muted page-col-wide" data-label={t("Expires")}>{token.expires_at ? when(token.expires_at) : "never"}</td>
                  <td className="muted page-col-wide" data-label={t("Created")}>{when(token.created_at)}</td>
                  <td className="actions">
                    <button
                      type="button"
                      className="ghost"
                      disabled={!canWrite || !token.enabled}
                      onClick={() => {
                        setRevokeError(null);
                        setPendingRevoke(token);
                      }}
                    >
                      Revoke
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </Panel>

      {creating ? (
        <CreateTokenDialog
          onClose={() => setCreating(false)}
          onCreated={(created) => {
            setCreating(false);
            setIssued(created);
            setNote(t("Created {name} with scope {scope}.", { name: created.name, scope: created.scopes }));
            tokens.reload();
          }}
        />
      ) : null}

      {pendingRevoke ? (
        <ConfirmDialog
          title={t("Revoke token “{name}”?", { name: pendingRevoke.name })}
          lede="The person using this token loses access immediately. Any automation using it starts failing on the next call."
          confirmLabel="Revoke token"
          busy={revokeBusy}
          error={revokeError}
          summary={t("{name} ({scopes}) will stop authenticating.", { name: pendingRevoke.name, scopes: pendingRevoke.scopes })}
          onConfirm={() => void revoke(pendingRevoke)}
          onClose={() => {
            if (!revokeBusy) setPendingRevoke(null);
          }}
        />
      ) : null}
    </>
  );
}

function CreateTokenDialog({
  onClose,
  onCreated,
}: {
  onClose: () => void;
  onCreated: (created: CreatedAdminToken) => void;
}) {
  const { t } = useI18n();
  const [name, setName] = useState("");
  const [role, setRole] = useState("admin");
  const [expires, setExpires] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const ready = Boolean(name.trim());

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    if (!name.trim()) {
      setError("A token name is required.");
      return;
    }
    setBusy(true);
    setError(null);
    try {
      const created = await send<CreatedAdminToken>("POST", "/admin/tokens", {
        name: name.trim(),
        scopes: role === "viewer" ? "read" : "read,write",
        role,
        expires_at: expires.trim() || null,
      });
      onCreated(created);
    } catch (e) {
      setError(e instanceof Error ? e.message : t("Could not create the token."));
    } finally {
      setBusy(false);
    }
  }

  return (
    <Dialog
      title={t("Create admin token")}
      lede="One token per person. Read-only is the safe default; grant write only when the person needs to change configuration."
      onClose={onClose}
      onSubmit={submit}
      summary={
        ready
          ? `${name.trim()} · ${role} · ${expires.trim() ? `expires ${expires.trim()}` : "no expiry"}`
          : t("Enter a name to create this token.")
      }
      summaryDim={!ready}
      error={error}
      actions={
        <>
          <button type="button" className="dlg-secondary" onClick={onClose}>
            Cancel
          </button>
          <button type="submit" className="dlg-primary" disabled={busy || !ready}>
            {busy ? "Creating…" : t("Create token")}
          </button>
        </>
      }
    >
      <DialogSection label={t("Token")} note="secret is shown once">
        <div className="dlg-grid two">
          <div className="dlg-field">
            <label htmlFor="token-name">
              Name <em>*</em>
            </label>
            <input
              id="token-name"
              className="dlg-input"
              value={name}
              placeholder="alice-readonly"
              onChange={(e) => {
                setName(e.target.value);
                setError(null);
              }}
              autoComplete="off"
              spellCheck={false}
            />
            <small>{t("Use the person's name so the audit trail is readable.")}</small>
          </div>
          <div className="dlg-field">
            <label htmlFor="token-role">{t("Role")}</label>
            <select
              id="token-role"
              className="dlg-input"
              value={role}
              onChange={(e) => setRole(e.target.value)}
            >
              <option value="viewer">{t("viewer — read only")}</option>
              <option value="admin">{t("admin — read and write")}</option>
              <option value="owner">{t("owner — full access")}</option>
            </select>
            <small>{t("Viewer can see configuration and usage, never change it.")}</small>
          </div>
          <div className="dlg-field">
            <label htmlFor="token-expires">{t("Expires")}</label>
            <input
              id="token-expires"
              className="dlg-input"
              value={expires}
              placeholder="2026-12-31T18:00:00Z (optional)"
              onChange={(e) => setExpires(e.target.value)}
              spellCheck={false}
            />
            <small>{t("Blank means no expiry. Expired tokens stop authenticating.")}</small>
          </div>
        </div>
      </DialogSection>
    </Dialog>
  );
}
