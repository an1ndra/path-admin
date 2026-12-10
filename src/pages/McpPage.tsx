import { useMemo, useState } from "react";
import { api, send } from "../api";
import { useAsync } from "../useAsync";
import { capabilities } from "../capabilities";
import { Badge, Empty, Panel, SkeletonTable, Updating } from "../components/ui";
import { ErrorNote } from "../components/ErrorNote";
import { ConfirmDialog } from "../components/ConfirmDialog";
import { Dialog, DialogSection } from "../components/Dialog";
import { when } from "../format";
import type { McpCatalogueEntry, McpCallRow, McpProbe, McpServerRow } from "../types";

/**
 * Remote MCP servers. The admin connects a vendor once and holds its token; clients reach
 * every server through the gateway with their own `sk-gw-...` key, so a vendor credential
 * never reaches a user's machine.
 */
export function McpPage() {
  const catalogue = useAsync(
    () => api<McpCatalogueEntry[]>("/admin/mcp/catalogue"),
    [],
    "admin:mcp:catalogue",
  );
  const servers = useAsync(() => api<McpServerRow[]>("/admin/mcp/servers"), [], "admin:mcp:servers");
  const calls = useAsync(
    () => api<{ data: McpCallRow[] }>("/admin/mcp/calls?limit=20"),
    [],
    "admin:mcp:calls",
  );
  const caps = useAsync(capabilities, [], "admin:capabilities");
  const canWrite = caps.data?.can_write !== false;
  const readOnlyHint = canWrite ? undefined : "This token is read-only";

  const [installing, setInstalling] = useState(false);
  const [rotating, setRotating] = useState<McpServerRow | null>(null);
  const [pendingDelete, setPendingDelete] = useState<McpServerRow | null>(null);
  const [probe, setProbe] = useState<McpProbe | null>(null);
  const [note, setNote] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<unknown>(null);

  const installed = useMemo(
    () => new Set((servers.data ?? []).map((server) => server.slug)),
    [servers.data],
  );

  async function reload() {
    servers.reload();
    catalogue.reload();
    calls.reload();
  }

  async function probeServer(row: McpServerRow) {
    setNote(`Probing ${row.slug}…`);
    setProbe(null);
    try {
      const result = await send<McpProbe>("POST", `/admin/mcp/servers/${row.id}/probe`);
      setProbe(result);
      setNote(
        result.ok
          ? `${row.slug}: ${result.tool_count} tool${result.tool_count === 1 ? "" : "s"} in ${result.latency_ms}ms`
          : `${row.slug}: ${result.error ?? "probe failed"}`,
      );
    } catch (e) {
      setNote(e instanceof Error ? e.message : "Probe failed");
    }
  }

  async function remove(row: McpServerRow) {
    setBusy(true);
    setError(null);
    try {
      await send("DELETE", `/admin/mcp/servers/${row.id}`);
      setNote(`Removed ${row.slug}.`);
      setPendingDelete(null);
      setProbe(null);
      await reload();
    } catch (e) {
      setError(e);
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      <div className="page-head page-head-titled">
        <div className="page-head-titles">
          <h1>MCP servers</h1>
          <p className="page-sub">
            Remote MCP servers connected once and shared with every client key. Path holds the
            vendor token; users call <span className="mono">/mcp</span> with their own key and
            only see the tools they are allowed.
          </p>
        </div>
        <button
          type="button"
          className="primary"
          onClick={() => {
            setError(null);
            setInstalling(true);
          }}
          disabled={!canWrite}
          title={readOnlyHint}
        >
          Install server
        </button>
      </div>

      {!canWrite ? (
        <p className="note" role="note">
          This token is read-only. Installing, probing, rotating and removing MCP servers are
          disabled.
        </p>
      ) : null}
      {note ? <p className="note">{note}</p> : null}

      <Panel
        title="Connected servers"
        hint="credentials are write-only"
        actions={
          servers.loading && servers.data ? <Updating label="Refreshing servers…" /> : undefined
        }
      >
        {servers.loading && !servers.data ? (
          <SkeletonTable rows={3} columns={6} />
        ) : servers.error ? (
          <ErrorNote error={servers.error} />
        ) : (servers.data ?? []).length === 0 ? (
          <Empty>
            No MCP servers yet. Install one from the catalogue — GitHub, GitLab, Cloudflare,
            Sentry, Linear and more ship with the gateway.
          </Empty>
        ) : (
          <table>
            <thead>
              <tr>
                <th>Server</th>
                <th>Endpoint</th>
                <th>Auth</th>
                <th>Token</th>
                <th>Tools</th>
                <th>State</th>
                <th />
              </tr>
            </thead>
            <tbody>
              {(servers.data ?? []).map((row) => (
                <tr key={row.id}>
                  <td>
                    {row.name}
                    <div className="muted mono">{row.slug}</div>
                  </td>
                  <td className="muted mono">{row.url}</td>
                  <td className="muted">
                    {row.auth_type}
                    {row.auth_header ? ` · ${row.auth_header}` : ""}
                  </td>
                  <td className="muted mono">{row.credential_hint ?? "—"}</td>
                  <td className="muted mono">{row.tool_allowlist || "all"}</td>
                  <td>
                    <Badge tone={row.enabled ? "good" : "warn"}>
                      {row.enabled ? "enabled" : "disabled"}
                    </Badge>
                  </td>
                  <td className="actions">
                    <button
                      type="button"
                      className="ghost"
                      onClick={() => void probeServer(row)}
                      disabled={!canWrite}
                      title={readOnlyHint}
                    >
                      Probe
                    </button>
                    <button
                      type="button"
                      className="ghost"
                      onClick={() => {
                        setError(null);
                        setRotating(row);
                      }}
                      disabled={!canWrite}
                      title={readOnlyHint}
                    >
                      Rotate
                    </button>
                    <button
                      type="button"
                      className="danger"
                      onClick={() => {
                        setError(null);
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

      {probe ? (
        <Panel
          title={`${probe.server} tools`}
          hint={probe.ok ? `${probe.tool_count} reachable` : "probe failed"}
          actions={
            <button type="button" className="ghost" onClick={() => setProbe(null)}>
              Dismiss
            </button>
          }
        >
          {probe.ok ? (
            probe.tools.length === 0 ? (
              <Empty>The token can reach the server but it lists no tools.</Empty>
            ) : (
              <p className="mono muted" style={{ padding: "10px 16px", lineHeight: 1.9 }}>
                {probe.tools.join(" · ")}
              </p>
            )
          ) : (
            <p className="note" role="alert">
              {probe.error}
            </p>
          )}
        </Panel>
      ) : null}

      <Panel title="Recent tool calls" hint="last 20">
        {calls.loading && !calls.data ? (
          <SkeletonTable rows={3} columns={5} />
        ) : calls.error ? (
          <ErrorNote error={calls.error} />
        ) : (calls.data?.data ?? []).length === 0 ? (
          <Empty>No tool calls yet.</Empty>
        ) : (
          <table>
            <thead>
              <tr>
                <th>When</th>
                <th>Key</th>
                <th>Server</th>
                <th>Tool</th>
                <th>Result</th>
              </tr>
            </thead>
            <tbody>
              {(calls.data?.data ?? []).map((row, index) => (
                <tr key={`${row.at}-${index}`}>
                  <td className="muted">{when(row.at)}</td>
                  <td className="muted">{row.key_name ?? "—"}</td>
                  <td className="muted mono">{row.server ?? "—"}</td>
                  <td className="muted mono">{row.tool ?? "—"}</td>
                  <td>
                    {row.ok ? (
                      <Badge tone="good">{row.latency_ms ?? 0}ms</Badge>
                    ) : (
                      <Badge tone="bad">{row.error_code ?? "error"}</Badge>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </Panel>

      {installing ? (
        <InstallDialog
          catalogue={catalogue.data ?? []}
          installed={installed}
          onClose={() => setInstalling(false)}
          onInstalled={async (slug) => {
            setInstalling(false);
            setNote(`Installed ${slug}. Probe it to confirm the token works.`);
            await reload();
          }}
        />
      ) : null}

      {rotating ? (
        <RotateDialog
          server={rotating}
          onClose={() => setRotating(null)}
          onRotated={async () => {
            setRotating(null);
            setNote(`Rotated the token for ${rotating.slug}.`);
            await reload();
          }}
        />
      ) : null}

      {pendingDelete ? (
        <ConfirmDialog
          title={`Remove MCP server “${pendingDelete.slug}”?`}
          lede="Clients lose its tools immediately and the stored credential is deleted with it. This cannot be undone."
          confirmLabel="Remove server"
          requireText={pendingDelete.slug}
          busy={busy}
          error={error}
          summary={`${pendingDelete.slug} and its credential will be removed.`}
          onConfirm={() => void remove(pendingDelete)}
          onClose={() => {
            if (!busy) setPendingDelete(null);
          }}
        />
      ) : null}
    </>
  );
}

const CUSTOM = "__custom";

function InstallDialog({
  catalogue,
  installed,
  onClose,
  onInstalled,
}: {
  catalogue: McpCatalogueEntry[];
  installed: Set<string>;
  onClose: () => void;
  onInstalled: (slug: string) => void | Promise<void>;
}) {
  const [choice, setChoice] = useState(CUSTOM);
  const [slug, setSlug] = useState("");
  const [name, setName] = useState("");
  const [url, setUrl] = useState("");
  const [authType, setAuthType] = useState("bearer");
  const [authHeader, setAuthHeader] = useState("");
  const [token, setToken] = useState("");
  const [allowlist, setAllowlist] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<unknown>(null);

  const entry = catalogue.find((item) => item.slug === choice) ?? null;
  const custom = choice === CUSTOM;
  const needsToken = custom ? authType !== "none" : entry?.auth_type !== "none";
  const ready = custom
    ? Boolean(slug.trim() && name.trim() && url.trim() && (!needsToken || token.trim()))
    : Boolean(entry && (!needsToken || token.trim()));

  async function install() {
    setBusy(true);
    setError(null);
    try {
      const payload: Record<string, unknown> = custom
        ? {
            slug: slug.trim(),
            name: name.trim(),
            url: url.trim(),
            transport: "streamable_http",
            auth_type: authType,
            auth_header: authHeader.trim() || undefined,
            token: token.trim() || undefined,
            tool_allowlist: allowlist.trim() || undefined,
          }
        : {
            catalogue_slug: choice,
            token: token.trim() || undefined,
            tool_allowlist: allowlist.trim() || undefined,
          };
      await send("POST", "/admin/mcp/servers", payload);
      await onInstalled(custom ? slug.trim() : choice);
    } catch (e) {
      setError(e);
    } finally {
      setBusy(false);
    }
  }

  const summary = ready
    ? custom
      ? `${slug.trim()} → ${url.trim()}`
      : `${entry?.name} · ${entry?.url}`
    : custom
      ? "A slug, name, URL and token are required."
      : "Choose a server and paste its token.";

  return (
    <Dialog
      title="Install MCP server"
      lede="The catalogue knows the endpoint, transport and auth mode. You provide the token; the gateway stores it encrypted and never shows it again."
      onClose={onClose}
      onSubmit={(event) => {
        event.preventDefault();
        void install();
      }}
      summary={summary}
      summaryDim={!ready}
      error={error}
      actions={
        <>
          <button type="button" className="dlg-secondary" onClick={onClose}>
            Cancel
          </button>
          <button type="submit" className="dlg-primary" disabled={busy || !ready}>
            {busy ? "Installing…" : "Install"}
          </button>
        </>
      }
    >
      <DialogSection label="Server" note="catalogue entries carry their own endpoint">
        <div className="dlg-grid">
          <div className="dlg-field">
            <label htmlFor="mcp-choice">Vendor</label>
            <select
              id="mcp-choice"
              className="dlg-input"
              value={choice}
              onChange={(e) => {
                setChoice(e.target.value);
                setToken("");
                setAllowlist("");
                setError(null);
              }}
            >
              {catalogue.map((item) => (
                <option key={item.slug} value={item.slug} disabled={installed.has(item.slug)}>
                  {item.name}
                  {item.category ? ` · ${item.category}` : ""}
                  {installed.has(item.slug) ? " (installed)" : ""}
                </option>
              ))}
              <option value={CUSTOM}>Custom server…</option>
            </select>
            <small>
              {entry?.notes ?? "Any Streamable HTTP MCP endpoint; https is required."}
            </small>
          </div>
        </div>
      </DialogSection>

      {custom ? (
        <DialogSection label="Endpoint" note="required">
          <div className="dlg-grid three">
            <div className="dlg-field">
              <label htmlFor="mcp-slug">
                Slug <em>*</em>
              </label>
              <input
                id="mcp-slug"
                className="dlg-input"
                value={slug}
                placeholder="acme"
                onChange={(e) => setSlug(e.target.value)}
                spellCheck={false}
              />
              <small>prefixes every tool name</small>
            </div>
            <div className="dlg-field">
              <label htmlFor="mcp-name">
                Name <em>*</em>
              </label>
              <input
                id="mcp-name"
                className="dlg-input"
                value={name}
                placeholder="Acme tools"
                onChange={(e) => setName(e.target.value)}
              />
            </div>
            <div className="dlg-field">
              <label htmlFor="mcp-url">
                URL <em>*</em>
              </label>
              <input
                id="mcp-url"
                className="dlg-input"
                value={url}
                placeholder="https://mcp.example.com/mcp"
                onChange={(e) => setUrl(e.target.value)}
                spellCheck={false}
              />
              <small>https, or http on loopback</small>
            </div>
          </div>
        </DialogSection>
      ) : null}

      <DialogSection label="Credential" note="encrypted at rest">
        <div className="dlg-grid three">
          {custom ? (
            <>
              <div className="dlg-field">
                <label htmlFor="mcp-auth">Auth</label>
                <select
                  id="mcp-auth"
                  className="dlg-input"
                  value={authType}
                  onChange={(e) => setAuthType(e.target.value)}
                >
                  <option value="bearer">bearer — Authorization header</option>
                  <option value="header">header — custom header</option>
                  <option value="none">none — open server</option>
                </select>
              </div>
              <div className="dlg-field">
                <label htmlFor="mcp-header">Header</label>
                <input
                  id="mcp-header"
                  className="dlg-input"
                  value={authHeader}
                  placeholder="X-API-Key"
                  onChange={(e) => setAuthHeader(e.target.value)}
                  disabled={authType !== "header"}
                />
                <small>only for the header mode</small>
              </div>
            </>
          ) : null}
          <div className="dlg-field">
            <label htmlFor="mcp-token">
              Token {needsToken ? <em>*</em> : null}
            </label>
            <input
              id="mcp-token"
              className="dlg-input"
              type="password"
              value={token}
              placeholder={entry?.token_label ?? "paste the token"}
              onChange={(e) => setToken(e.target.value)}
              autoComplete="off"
              disabled={!needsToken}
            />
            <small>{needsToken ? "stored encrypted, shown only as ****" : "this server needs none"}</small>
          </div>
          <div className="dlg-field">
            <label htmlFor="mcp-allowlist">Tool allowlist</label>
            <input
              id="mcp-allowlist"
              className="dlg-input"
              value={allowlist}
              placeholder="list_*, get_*"
              onChange={(e) => setAllowlist(e.target.value)}
              spellCheck={false}
            />
            <small>blank exposes every tool</small>
          </div>
        </div>
      </DialogSection>
    </Dialog>
  );
}

function RotateDialog({
  server,
  onClose,
  onRotated,
}: {
  server: McpServerRow;
  onClose: () => void;
  onRotated: () => void | Promise<void>;
}) {
  const [token, setToken] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<unknown>(null);

  async function rotate() {
    setBusy(true);
    setError(null);
    try {
      await send("POST", `/admin/mcp/servers/${server.id}/rotate`, { token: token.trim() });
      await onRotated();
    } catch (e) {
      setError(e);
    } finally {
      setBusy(false);
    }
  }

  return (
    <Dialog
      title={`Rotate the token for ${server.slug}`}
      lede="The new token replaces the stored one immediately; the old value is not kept anywhere."
      onClose={onClose}
      onSubmit={(event) => {
        event.preventDefault();
        void rotate();
      }}
      summary={token.trim() ? `Replaces the credential for ${server.slug}.` : "Paste the new token."}
      summaryDim={!token.trim()}
      error={error}
      actions={
        <>
          <button type="button" className="dlg-secondary" onClick={onClose}>
            Cancel
          </button>
          <button type="submit" className="dlg-primary" disabled={busy || !token.trim()}>
            {busy ? "Rotating…" : "Rotate token"}
          </button>
        </>
      }
    >
      <DialogSection label="New credential" note="write-only">
        <div className="dlg-grid">
          <div className="dlg-field">
            <label htmlFor="mcp-rotate">
              Token <em>*</em>
            </label>
            <input
              id="mcp-rotate"
              className="dlg-input"
              type="password"
              value={token}
              onChange={(e) => setToken(e.target.value)}
              autoComplete="off"
            />
            <small>current: {server.credential_hint ?? "none"}</small>
          </div>
        </div>
      </DialogSection>
    </Dialog>
  );
}
