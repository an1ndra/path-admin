import { useMemo, useState } from "react";
import { api, send } from "../api";
import { useAsync } from "../useAsync";
import { capabilities } from "../capabilities";
import { Badge, Empty, Panel, SkeletonTable } from "../components/ui";
import { ErrorNote } from "../components/ErrorNote";
import { ConfirmDialog } from "../components/ConfirmDialog";
import { Dialog, DialogSection } from "../components/Dialog";
import { ms, num, when } from "../format";
import { Bars, Ranked, type Bar } from "../components/chart";
import type { McpCatalogueEntry, McpCallRow, McpProbe, McpServerRow, McpStats } from "../types";
import "../styles/dashboard.css";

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
  const [windowPreset, setWindowPreset] = useState("24h");
  const [metric, setMetric] = useState<"requests" | "failures" | "latency">("requests");
  const stats = useAsync(
    () => api<McpStats>(`/admin/mcp/stats?window=${windowPreset}`),
    [windowPreset],
    `admin:mcp:stats:${windowPreset}`,
  );
  const caps = useAsync(capabilities, [], "admin:capabilities");
  const canWrite = caps.data?.can_write !== false;
  const readOnlyHint = canWrite ? undefined : "This token is read-only";

  const [installing, setInstalling] = useState(false);
  const [installChoice, setInstallChoice] = useState<string | undefined>(undefined);
  const [query, setQuery] = useState("");
  const [stateFilter, setStateFilter] = useState<"all" | "enabled" | "disabled" | "new">("all");
  const [catalogueEdit, setCatalogueEdit] = useState<McpCatalogueEntry | "new" | null>(null);
  const [catalogueDelete, setCatalogueDelete] = useState<McpCatalogueEntry | null>(null);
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

  async function toggle(row: McpServerRow) {
    setError(null);
    try {
      await send("PATCH", `/admin/mcp/servers/${row.id}`, { enabled: !row.enabled });
      setNote(`${row.slug} ${row.enabled ? "disabled" : "enabled"}.`);
      await reload();
    } catch (e) {
      setNote(e instanceof Error ? e.message : "Could not change the server state");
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

  async function removeCatalogue(entry: McpCatalogueEntry) {
    setBusy(true);
    setError(null);
    try {
      await send("DELETE", `/admin/mcp/catalogue/${entry.slug}`);
      setNote(`Removed catalogue entry ${entry.slug}.`);
      setCatalogueDelete(null);
      await reload();
    } catch (e) {
      setError(e);
    } finally {
      setBusy(false);
    }
  }

  const serverBySlug = new Map((servers.data ?? []).map((row) => [row.slug, row]));
  const catalogueSlugs = new Set((catalogue.data ?? []).map((entry) => entry.slug));
  const unifiedRows = [
    ...(catalogue.data ?? []).map((entry) => ({
      slug: entry.slug,
      name: entry.name,
      category: entry.category ?? "",
      endpoint: entry.url,
      auth: entry.auth_type,
      authHeader: entry.auth_header ?? "",
      entry,
      server: serverBySlug.get(entry.slug) ?? null,
    })),
    ...(servers.data ?? [])
      .filter((row) => !catalogueSlugs.has(row.slug))
      .map((row) => ({
        slug: row.slug,
        name: row.name,
        category: row.category ?? "custom",
        endpoint: row.url,
        auth: row.auth_type,
        authHeader: row.auth_header ?? "",
        entry: null as McpCatalogueEntry | null,
        server: row as McpServerRow | null,
      })),
  ];
  const visibleRows = unifiedRows.filter((row) => {
    if (stateFilter === "enabled" && !row.server?.enabled) return false;
    if (stateFilter === "disabled" && !(row.server && !row.server.enabled)) return false;
    if (stateFilter === "new" && row.server) return false;
    const needle = query.trim().toLowerCase();
    if (!needle) return true;
    return `${row.name} ${row.slug} ${row.category} ${row.endpoint}`.toLowerCase().includes(needle);
  });
  const hostOf = (url: string) => {
    try {
      return new URL(url).host;
    } catch {
      return url;
    }
  };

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
            setInstallChoice(undefined);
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

      <div className="dashboard-kpis" aria-hidden={stats.loading && !stats.data ? true : undefined}>
        {[
          ["Calls", stats.data ? num(stats.data.requests) : "—"],
          [
            "Errors",
            stats.data
              ? `${num(stats.data.errors)} (${(stats.data.error_rate * 100).toFixed(1)}%)`
              : "—",
          ],
          ["p95 latency", stats.data ? ms(stats.data.p95_latency_ms) : "—"],
          [
            "Data",
            stats.data
              ? `${num(Math.round((stats.data.request_bytes + stats.data.response_bytes) / 1024))} KiB`
              : "—",
          ],
        ].map(([label, value]) => (
          <div className="dashboard-kpi" key={label}>
            <div className="dashboard-kpi-head">
              <span className="dashboard-kpi-label">{label}</span>
            </div>
            <span className="dashboard-kpi-value">{value}</span>
          </div>
        ))}
      </div>

      <Panel
        title="MCP calls over time"
        hint={`${windowPreset} window`}
        actions={
          <>
            <div className="segmented chart-metric" role="group" aria-label="Window">
              {[
                ["24h", "24h"],
                ["3d", "3d"],
                ["7d", "7d"],
                ["30d", "30d"],
              ].map(([id, label]) => (
                <button
                  key={id}
                  type="button"
                  aria-pressed={windowPreset === id}
                  className={windowPreset === id ? "is-active" : undefined}
                  onClick={() => setWindowPreset(id)}
                >
                  {label}
                </button>
              ))}
            </div>
            <div className="segmented chart-metric" role="group" aria-label="Chart metric">
              {(
                [
                  ["requests", "Requests"],
                  ["failures", "Errors"],
                  ["latency", "Latency"],
                ] as const
              ).map(([id, label]) => (
                <button
                  key={id}
                  type="button"
                  aria-pressed={metric === id}
                  className={metric === id ? "is-active" : undefined}
                  onClick={() => setMetric(id)}
                >
                  {label}
                </button>
              ))}
            </div>
          </>
        }
      >
        {stats.loading && !stats.data ? (
          <SkeletonTable rows={1} columns={1} />
        ) : stats.error ? (
          <p className="muted" role="note">
            Analytics are unavailable right now ({stats.error}).
          </p>
        ) : (
          <Bars
            data={(stats.data?.series ?? []).map((point) => {
              const at = new Date(point.from);
              const daily = (stats.data?.bucket_seconds ?? 3600) >= 86400;
              const value =
                metric === "latency"
                  ? point.p95_latency_ms
                  : metric === "failures"
                    ? point.failures
                    : point.requests;
              return {
                label: daily
                  ? at.toLocaleDateString(undefined, { month: "short", day: "numeric" })
                  : at.toLocaleTimeString(undefined, { hour: "2-digit", minute: "2-digit" }),
                value,
                title: `${when(point.from)} · ${num(point.requests)} calls · ${num(point.failures)} errors · p95 ${ms(point.p95_latency_ms)}`,
              } satisfies Bar;
            })}
            format={
              metric === "latency"
                ? (v) => ms(v)
                : metric === "failures"
                  ? (v) => `${num(v)} errors`
                  : (v) => `${num(v)} calls`
            }
            emptyHint="No MCP calls in this window yet."
          />
        )}
      </Panel>

      <Panel title="Calls by server" hint="top 8">
        {stats.data && stats.data.by_server.length > 0 ? (
          <Ranked
            data={stats.data.by_server.slice(0, 8).map((row) => ({
              label: row.server,
              value: row.requests,
              title: `${num(row.requests)} calls · ${num(row.errors)} errors`,
            }))}
            format={(v) => num(v)}
          />
        ) : (
          <Empty>Nothing called yet.</Empty>
        )}
      </Panel>

      <Panel title="Top tools" hint="top 8">
        {stats.data && stats.data.by_tool.length > 0 ? (
          <Ranked
            data={stats.data.by_tool.slice(0, 8).map((row) => ({
              label: row.tool,
              value: row.requests,
              title: `${num(row.requests)} calls · ${num(row.errors)} errors`,
            }))}
            format={(v) => num(v)}
          />
        ) : (
          <Empty>Nothing called yet.</Empty>
        )}
      </Panel>

      <Panel
        title="Servers"
        hint={`${visibleRows.length} shown`}
        actions={
          <>
            <input
              className="dlg-input"
              style={{ width: 190, height: 30 }}
              value={query}
              placeholder="Search servers…"
              aria-label="Search servers"
              onChange={(e) => setQuery(e.target.value)}
            />
            <div className="segmented chart-metric" role="group" aria-label="Filter by state">
              {(
                [
                  ["all", "All"],
                  ["enabled", "Enabled"],
                  ["disabled", "Disabled"],
                  ["new", "Not installed"],
                ] as const
              ).map(([id, label]) => (
                <button
                  key={id}
                  type="button"
                  aria-pressed={stateFilter === id}
                  className={stateFilter === id ? "is-active" : undefined}
                  onClick={() => setStateFilter(id)}
                >
                  {label}
                </button>
              ))}
            </div>
            <button
              type="button"
              className="ghost"
              onClick={() => setCatalogueEdit("new")}
              disabled={!canWrite}
              title={readOnlyHint}
            >
              New catalogue entry
            </button>
          </>
        }
      >
        {servers.loading && !servers.data && catalogue.loading && !catalogue.data ? (
          <SkeletonTable rows={5} columns={6} />
        ) : servers.error && catalogue.error ? (
          <ErrorNote error={servers.error} />
        ) : visibleRows.length === 0 ? (
          <Empty>
            {query || stateFilter !== "all"
              ? "No servers match that filter."
              : "No MCP servers yet. Install one from the catalogue — entries you add appear here too."}
          </Empty>
        ) : (
          <table>
            <thead>
              <tr>
                <th>Server</th>
                <th>Endpoint</th>
                <th>Auth</th>
                <th>Token</th>
                <th>State</th>
                <th />
              </tr>
            </thead>
            <tbody>
              {visibleRows.map((row) => {
                const server = row.server;
                return (
                  <tr key={row.slug}>
                    <td>
                      {row.name}
                      <div className="muted mono">
                        {row.slug}
                        {row.category ? ` · ${row.category}` : ""}
                      </div>
                    </td>
                    <td className="muted mono" title={row.endpoint}>
                      {hostOf(row.endpoint)}
                    </td>
                    <td className="muted">
                      {row.auth}
                      {row.authHeader ? ` · ${row.authHeader}` : ""}
                    </td>
                    <td className="muted mono">{server?.credential_hint ?? "—"}</td>
                    <td>
                      {!server ? (
                        <Badge tone="warn">not installed</Badge>
                      ) : server.enabled ? (
                        <Badge tone="good">enabled</Badge>
                      ) : (
                        <Badge tone="warn">disabled</Badge>
                      )}
                    </td>
                    <td className="actions">
                      {!server ? (
                        <>
                          <button
                            type="button"
                            className="ghost"
                            onClick={() => {
                              setError(null);
                              setInstallChoice(row.slug);
                              setInstalling(true);
                            }}
                            disabled={!canWrite}
                            title={readOnlyHint}
                          >
                            Install
                          </button>
                          {row.entry ? (
                            <button
                              type="button"
                              className="ghost"
                              onClick={() => setCatalogueEdit(row.entry!)}
                              disabled={!canWrite}
                              title={readOnlyHint}
                            >
                              Edit template
                            </button>
                          ) : null}
                        </>
                      ) : (
                        <>
                          <button
                            type="button"
                            className="ghost"
                            onClick={() => void probeServer(server)}
                            disabled={!canWrite}
                            title={readOnlyHint}
                          >
                            Probe
                          </button>
                          <button
                            type="button"
                            className="ghost"
                            onClick={() => void toggle(server)}
                            disabled={!canWrite}
                            title={readOnlyHint}
                          >
                            {server.enabled ? "Disable" : "Enable"}
                          </button>
                          <button
                            type="button"
                            className="ghost"
                            onClick={() => {
                              setError(null);
                              setRotating(server);
                            }}
                            disabled={!canWrite}
                            title={readOnlyHint}
                          >
                            Rotate
                          </button>
                          {row.entry ? (
                            <button
                              type="button"
                              className="ghost"
                              onClick={() => setCatalogueEdit(row.entry!)}
                              disabled={!canWrite}
                              title={readOnlyHint}
                            >
                              Template
                            </button>
                          ) : null}
                          <button
                            type="button"
                            className="danger"
                            onClick={() => {
                              setError(null);
                              setPendingDelete(server);
                            }}
                            disabled={!canWrite}
                            title={readOnlyHint}
                          >
                            Delete
                          </button>
                        </>
                      )}
                    </td>
                  </tr>
                );
              })}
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
          initialSlug={installChoice}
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

      {catalogueEdit ? (
        <CatalogueDialog
          entry={catalogueEdit === "new" ? null : catalogueEdit}
          onClose={() => setCatalogueEdit(null)}
          onSaved={async () => {
            const slug = catalogueEdit === "new" ? "entry" : catalogueEdit.slug;
            setCatalogueEdit(null);
            setNote(`Saved catalogue entry ${slug}.`);
            await reload();
          }}
        />
      ) : null}

      {catalogueDelete ? (
        <ConfirmDialog
          title={`Delete catalogue entry “${catalogueDelete.slug}”?`}
          lede="Installed servers keep the endpoint they were installed with; only the template goes."
          confirmLabel="Delete entry"
          requireText={catalogueDelete.slug}
          busy={busy}
          error={error}
          summary={`${catalogueDelete.slug} will no longer be offered for install.`}
          onConfirm={() => void removeCatalogue(catalogueDelete)}
          onClose={() => {
            if (!busy) setCatalogueDelete(null);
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
  initialSlug,
  onClose,
  onInstalled,
}: {
  catalogue: McpCatalogueEntry[];
  installed: Set<string>;
  initialSlug?: string;
  onClose: () => void;
  onInstalled: (slug: string) => void | Promise<void>;
}) {
  const [choice, setChoice] = useState(initialSlug ?? CUSTOM);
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
  // A blank token installs the server disabled rather than blocking the install: the whole
  // catalogue can be connected in one pass and credentials filled in as they arrive.
  const ready = custom
    ? Boolean(slug.trim() && name.trim() && url.trim())
    : Boolean(entry);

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
            enabled: token.trim() !== "" || authType === "none",
            tool_allowlist: allowlist.trim() || undefined,
          }
        : {
            catalogue_slug: choice,
            token: token.trim() || undefined,
            enabled: token.trim() !== "" || entry?.auth_type === "none",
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
    ? token.trim() || (!custom && entry?.auth_type === "none") || (custom && authType === "none")
      ? custom
        ? `${slug.trim()} → ${url.trim()}`
        : `${entry?.name} · ${entry?.url}`
      : `${custom ? slug.trim() : entry?.slug} installs disabled — add its token to enable it`
    : custom
      ? "A slug, name and URL are required."
      : "Choose a server.";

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
            <label htmlFor="mcp-token">Token</label>
            <input
              id="mcp-token"
              className="dlg-input"
              type="password"
              value={token}
              placeholder={entry?.token_label ?? "paste the token"}
              onChange={(e) => setToken(e.target.value)}
              autoComplete="off"
              disabled={
                custom ? authType === "none" : entry?.auth_type === "none"
              }
            />
            <small>
              {custom
                ? authType === "none"
                  ? "this server needs none"
                  : "blank installs disabled; rotate later to enable"
                : entry?.auth_type === "none"
                  ? "this server needs none"
                  : "blank installs disabled; rotate later to enable"}
            </small>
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
  const [enable, setEnable] = useState(!server.enabled);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<unknown>(null);

  async function rotate() {
    setBusy(true);
    setError(null);
    try {
      await send("POST", `/admin/mcp/servers/${server.id}/rotate`, { token: token.trim() });
      if (enable && !server.enabled) {
        await send("PATCH", `/admin/mcp/servers/${server.id}`, { enabled: true });
      }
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
          <label className="dlg-tile">
            <input
              type="checkbox"
              checked={enable}
              onChange={(e) => setEnable(e.target.checked)}
            />
            <span>
              <strong>Enable this server</strong>
              <small>it is currently {server.enabled ? "enabled" : "disabled"}</small>
            </span>
          </label>
        </div>
      </DialogSection>
    </Dialog>
  );
}

/** Add or edit a catalogue template. Stored in the database, seeded from the jar files. */
function CatalogueDialog({
  entry,
  onClose,
  onSaved,
}: {
  entry: McpCatalogueEntry | null;
  onClose: () => void;
  onSaved: () => void | Promise<void>;
}) {
  const [slug, setSlug] = useState(entry?.slug ?? "");
  const [name, setName] = useState(entry?.name ?? "");
  const [category, setCategory] = useState(entry?.category ?? "");
  const [docs, setDocs] = useState(entry?.docs ?? "");
  const [url, setUrl] = useState(entry?.url ?? "");
  const [transport, setTransport] = useState(entry?.transport ?? "streamable_http");
  const [auth, setAuth] = useState(entry?.auth_type ?? "bearer");
  const [authHeader, setAuthHeader] = useState(entry?.auth_header ?? "");
  const [tokenLabel, setTokenLabel] = useState(entry?.token_label ?? "");
  const [notes, setNotes] = useState(entry?.notes ?? "");
  const [allowlist, setAllowlist] = useState(entry?.tool_allowlist ?? "");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<unknown>(null);

  const ready = Boolean(slug.trim() && name.trim() && url.trim());
  const creating = entry === null;

  async function save() {
    setBusy(true);
    setError(null);
    try {
      const payload: Record<string, unknown> = {
        slug: slug.trim(),
        name: name.trim(),
        category: category.trim() || undefined,
        docs: docs.trim() || undefined,
        url: url.trim(),
        transport,
        auth,
        auth_header: authHeader.trim() || undefined,
        token_label: tokenLabel.trim() || undefined,
        notes: notes.trim() || undefined,
        tool_allowlist: allowlist.trim() || undefined,
      };
      if (creating) {
        await send("POST", "/admin/mcp/catalogue", payload);
      } else {
        await send("PATCH", `/admin/mcp/catalogue/${entry.slug}`, payload);
      }
      await onSaved();
    } catch (e) {
      setError(e);
    } finally {
      setBusy(false);
    }
  }

  const field = (
    id: string,
    label: string,
    value: string,
    set: (v: string) => void,
    placeholder: string,
    hint?: string,
    required = false,
  ) => (
    <div className="dlg-field">
      <label htmlFor={id}>
        {label} {required ? <em>*</em> : null}
      </label>
      <input
        id={id}
        className="dlg-input"
        value={value}
        placeholder={placeholder}
        onChange={(e) => set(e.target.value)}
        spellCheck={false}
      />
      {hint ? <small>{hint}</small> : null}
    </div>
  );

  return (
    <Dialog
      title={creating ? "New catalogue entry" : `Edit ${entry.slug}`}
      lede="A template an admin installs servers from. Editing it does not change servers already installed."
      onClose={onClose}
      onSubmit={(event) => {
        event.preventDefault();
        void save();
      }}
      summary={ready ? `${slug.trim()} → ${url.trim()}` : "A slug, name and URL are required."}
      summaryDim={!ready}
      error={error}
      actions={
        <>
          <button type="button" className="dlg-secondary" onClick={onClose}>
            Cancel
          </button>
          <button type="submit" className="dlg-primary" disabled={busy || !ready}>
            {busy ? "Saving…" : creating ? "Add entry" : "Save changes"}
          </button>
        </>
      }
    >
      <DialogSection label="Server" note="required">
        <div className="dlg-grid three">
          {field("cat-slug", "Slug", slug, setSlug, "acme", "prefixes every tool name", true)}
          {field("cat-name", "Name", name, setName, "Acme tools", undefined, true)}
          {field("cat-url", "URL", url, setUrl, "https://mcp.example.com/mcp", "https, or http on loopback", true)}
        </div>
      </DialogSection>
      <DialogSection label="Auth" note="how the stored token is sent">
        <div className="dlg-grid three">
          <div className="dlg-field">
            <label htmlFor="cat-transport">Transport</label>
            <select
              id="cat-transport"
              className="dlg-input"
              value={transport}
              onChange={(e) => setTransport(e.target.value)}
            >
              <option value="streamable_http">streamable_http</option>
              <option value="sse">sse — legacy, refused by the gateway</option>
            </select>
          </div>
          <div className="dlg-field">
            <label htmlFor="cat-auth">Auth</label>
            <select
              id="cat-auth"
              className="dlg-input"
              value={auth}
              onChange={(e) => setAuth(e.target.value)}
            >
              <option value="bearer">bearer — Authorization header</option>
              <option value="header">header — custom header</option>
              <option value="none">none — open server</option>
            </select>
          </div>
          {field("cat-header", "Header", authHeader, setAuthHeader, "X-API-Key", "only for the header mode")}
        </div>
      </DialogSection>
      <DialogSection label="Display" note="optional">
        <div className="dlg-grid three">
          {field("cat-category", "Category", category, setCategory, "search")}
          {field("cat-docs", "Docs URL", docs, setDocs, "https://…")}
          {field("cat-token-label", "Token label", tokenLabel, setTokenLabel, "API key")}
          {field("cat-allowlist", "Default tool allowlist", allowlist, setAllowlist, "list_*", "blank exposes every tool")}
        </div>
        <div className="dlg-grid">
          <div className="dlg-field">
            <label htmlFor="cat-notes">Notes</label>
            <input
              id="cat-notes"
              className="dlg-input"
              value={notes}
              placeholder="What the token should be scoped to"
              onChange={(e) => setNotes(e.target.value)}
            />
          </div>
        </div>
      </DialogSection>
    </Dialog>
  );
}
