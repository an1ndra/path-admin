import { useMemo, useState } from "react";
import { Activity, Pencil, Plus, Power, RotateCw, SlidersHorizontal, Trash2 } from "lucide-react";
import { api, send } from "../api";
import { useAsync } from "../useAsync";
import { capabilities } from "../capabilities";
import { Badge, Empty, Panel, SkeletonTable } from "../components/ui";
import { ErrorNote } from "../components/ErrorNote";
import { ConfirmDialog } from "../components/ConfirmDialog";
import { Dialog, DialogSection } from "../components/Dialog";
import { useI18n } from "../i18n";
import { useToast } from "../components/Toast";
import type { McpCatalogueEntry, McpProbe, McpServerRow } from "../types";

/**
 * Remote MCP servers. The admin connects a vendor once and holds its token; clients reach
 * every server through the gateway with their own `sk-gw-...` key, so a vendor credential
 * never reaches a user's machine.
 */
export function McpPage() {
  const { t } = useI18n();
  const toast = useToast();
  const catalogue = useAsync(
    () => api<McpCatalogueEntry[]>("/admin/mcp/catalogue"),
    [],
    "admin:mcp:catalogue",
  );
  const servers = useAsync(() => api<McpServerRow[]>("/admin/mcp/servers"), [], "admin:mcp:servers");
  const caps = useAsync(capabilities, [], "admin:capabilities");
  const canWrite = caps.data?.can_write !== false;
  const readOnlyHint = canWrite ? undefined : t("This token is read-only");

  const [installing, setInstalling] = useState(false);
  const [installChoice, setInstallChoice] = useState<string | undefined>(undefined);
  const [query, setQuery] = useState("");
  const [stateFilter, setStateFilter] = useState<"all" | "enabled" | "disabled" | "new">("all");
  const [catalogueEdit, setCatalogueEdit] = useState<McpCatalogueEntry | "new" | null>(null);
  const [catalogueDelete, setCatalogueDelete] = useState<McpCatalogueEntry | null>(null);
  const [rotating, setRotating] = useState<McpServerRow | null>(null);
  const [pendingDelete, setPendingDelete] = useState<McpServerRow | null>(null);
  const [probe, setProbe] = useState<McpProbe | null>(null);
    const [busy, setBusy] = useState(false);
  const [error, setError] = useState<unknown>(null);

  const installed = useMemo(
    () => new Set((servers.data ?? []).map((server) => server.slug)),
    [servers.data],
  );

  async function reload() {
    servers.reload();
    catalogue.reload();
  }

  async function probeServer(row: McpServerRow) {
    toast.info(t("Probing {slug}…", { slug: row.slug }));
    setProbe(null);
    try {
      const result = await send<McpProbe>("POST", `/admin/mcp/servers/${row.id}/probe`);
      setProbe(result);
      toast.success(
        result.ok
          ? (result.tool_count === 1
              ? t("{slug}: {count} tool in {ms}ms", { slug: row.slug, count: result.tool_count, ms: result.latency_ms })
              : t("{slug}: {count} tools in {ms}ms", { slug: row.slug, count: result.tool_count, ms: result.latency_ms }))
          : t("{slug}: {error}", { slug: row.slug, error: result.error ?? t("Probe failed") }),
      );
    } catch (e) {
      toast.error(e instanceof Error ? e.message : t("Probe failed"));
    }
  }

  async function toggle(row: McpServerRow) {
    setError(null);
    try {
      await send("PATCH", `/admin/mcp/servers/${row.id}`, { enabled: !row.enabled });
      toast.success(t("{slug} {state}.", { slug: row.slug, state: row.enabled ? t("enabled") : t("disabled") }));
      await reload();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : t("Could not change the server state"));
    }
  }

  async function remove(row: McpServerRow) {
    setBusy(true);
    setError(null);
    try {
      await send("DELETE", `/admin/mcp/servers/${row.id}`);
      toast.success(t("Removed {slug}.", { slug: row.slug }));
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
      toast.success(t("Removed catalogue entry {slug}.", { slug: entry.slug }));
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
        category: row.category ?? t("custom"),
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
          <h1>{t("MCP servers")}</h1>
          <p className="page-sub">
            {t(
              "Remote MCP servers connected once and shared with every client key. Path holds the vendor token; users call /mcp with their own key and only see the tools they are allowed.",
            )}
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
            <Plus size={15} aria-hidden="true" style={{ verticalAlign: "-2px", marginRight: 5 }} />
          {t("Install server")}
        </button>
      </div>

      {!canWrite ? (
        <p className="note" role="note">
          This token is read-only. Installing, probing, rotating and removing MCP servers are
          disabled.
        </p>
      ) : null}
      

      <Panel
        title={t("Servers")}
        hint={t("{count} shown", { count: visibleRows.length })}
        actions={
          <>
            <input
              className="dlg-input"
              style={{ width: 190, height: 32 }}
              value={query}
              placeholder={t("Search servers…")}
              aria-label={t("Search servers")}
              onChange={(e) => setQuery(e.target.value)}
            />
            <div className="segmented chart-metric" role="group" aria-label={t("Filter by state")}>
              {(
                [
                  ["all", t("All")],
                  ["enabled", t("Enabled")],
                  ["disabled", t("Disabled")],
                  ["new", t("Not installed")],
                ] as const
              ).map(([id, label]) => (
                <button
                  key={id}
                  type="button"
                  aria-pressed={stateFilter === id}
                  className={stateFilter === id ? "on" : undefined}
                  onClick={() => setStateFilter(id)}
                >
                  {label}
                </button>
              ))}
            </div>
            <button
              type="button"
              className="ghost small"
              onClick={() => setCatalogueEdit("new")}
              disabled={!canWrite}
              title={readOnlyHint}
            >
                {t("New catalogue entry")}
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
          <table className="rc-table">
            <thead>
              <tr>
                <th>{t("Server")}</th>
                <th className="page-col-wide">{t("Endpoint")}</th>
                <th className="page-col-mid">{t("Auth")}</th>
                <th className="page-col-wide">{t("Token")}</th>
                <th>{t("State")}</th>
                <th />
              </tr>
            </thead>
            <tbody>
              {visibleRows.map((row) => {
                const server = row.server;
                return (
                  <tr key={row.slug}>
                    <td data-label={t("Server")}>
                      {row.name}
                      <div className="muted mono">
                        {row.slug}
                        {row.category ? ` · ${row.category}` : ""}
                      </div>
                    </td>
                    <td className="muted mono page-trunc page-col-wide" title={row.endpoint} data-label={t("Endpoint")}>
                      {hostOf(row.endpoint)}
                    </td>
                    <td className="muted page-col-mid" data-label={t("Auth")}>
                      {row.auth}
                      {row.authHeader ? ` · ${row.authHeader}` : ""}
                    </td>
                    <td className="muted mono page-col-wide" data-label={t("Token")}>{server?.credential_hint ?? "—"}</td>
                    <td data-label={t("State")}>
                      {!server ? (
                        <Badge tone="warn">{t("not installed")}</Badge>
                      ) : server.enabled ? (
                        <Badge tone="good">{t("enabled")}</Badge>
                      ) : (
                        <Badge tone="warn">{t("disabled")}</Badge>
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
                            <Plus size={13} aria-hidden="true" style={{ verticalAlign: "-2px", marginRight: 5 }} />
                            {t("Install")}
                          </button>
                          {row.entry ? (
                            <button
                              type="button"
                              className="ghost"
                              onClick={() => setCatalogueEdit(row.entry!)}
                              disabled={!canWrite}
                              title={readOnlyHint}
                            >
                              <Pencil size={13} aria-hidden="true" style={{ verticalAlign: "-2px", marginRight: 5 }} />
                              {t("Edit template")}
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
                            <Activity size={13} aria-hidden="true" style={{ verticalAlign: "-2px", marginRight: 5 }} />
                            {t("Probe")}
                          </button>
                          <button
                            type="button"
                            className="ghost"
                            onClick={() => void toggle(server)}
                            disabled={!canWrite}
                            title={readOnlyHint}
                          >
                            <Power size={13} aria-hidden="true" style={{ verticalAlign: "-2px", marginRight: 5 }} />
                            {server.enabled ? t("Disable") : t("Enable")}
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
                            <RotateCw size={13} aria-hidden="true" style={{ verticalAlign: "-2px", marginRight: 5 }} />
                            {t("Rotate")}
                          </button>
                          {row.entry ? (
                            <button
                              type="button"
                              className="ghost"
                              onClick={() => setCatalogueEdit(row.entry!)}
                              disabled={!canWrite}
                              title={readOnlyHint}
                            >
                              <SlidersHorizontal size={13} aria-hidden="true" style={{ verticalAlign: "-2px", marginRight: 5 }} />
                              {t("Template")}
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
                            <Trash2 size={13} aria-hidden="true" style={{ verticalAlign: "-2px", marginRight: 5 }} />
                            {t("Delete")}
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
          title={t("{slug} tools", { slug: probe.server })}
          hint={probe.ok ? t("{count} reachable", { count: probe.tool_count }) : t("Probe failed")}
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

      {installing ? (
        <InstallDialog
          catalogue={catalogue.data ?? []}
          installed={installed}
          initialSlug={installChoice}
          onClose={() => setInstalling(false)}
          onInstalled={async (slug) => {
            setInstalling(false);
            toast.success(t("Installed {slug}. Probe it to confirm the token works.", { slug }));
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
            toast.success(t("Rotated the token for {slug}.", { slug: rotating.slug }));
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
            toast.success(t("Saved catalogue entry {slug}.", { slug }));
            await reload();
          }}
        />
      ) : null}

      {catalogueDelete ? (
        <ConfirmDialog
          title={t("Delete catalogue entry “{slug}”?", { slug: catalogueDelete.slug })}
          lede="Installed servers keep the endpoint they were installed with; only the template goes."
          confirmLabel="Delete entry"
          requireText={catalogueDelete.slug}
          busy={busy}
          error={error}
          summary={t("{slug} will no longer be offered for install.", { slug: catalogueDelete.slug })}
          onConfirm={() => void removeCatalogue(catalogueDelete)}
          onClose={() => {
            if (!busy) setCatalogueDelete(null);
          }}
        />
      ) : null}

      {pendingDelete ? (
        <ConfirmDialog
          title={t("Remove MCP server “{slug}”?", { slug: pendingDelete.slug })}
          lede="Clients lose its tools immediately and the stored credential is deleted with it. This cannot be undone."
          confirmLabel="Remove server"
          requireText={pendingDelete.slug}
          busy={busy}
          error={error}
          summary={t("{slug} and its credential will be removed.", { slug: pendingDelete.slug })}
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
  const { t } = useI18n();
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
      : t("{slug} installs disabled — add its token to enable it", { slug: custom ? slug.trim() : (entry?.slug ?? "") })
    : custom
      ? "A slug, name and URL are required."
      : "Choose a server.";

  return (
    <Dialog
      title={t("Install MCP server")}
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
            {busy ? "Installing…" : t("Install")}
          </button>
        </>
      }
    >
      <DialogSection label={t("Server")} note="catalogue entries carry their own endpoint">
        <div className="dlg-grid">
          <div className="dlg-field">
            <label htmlFor="mcp-choice">{t("Vendor")}</label>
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
              <option value={CUSTOM}>{t("Custom server…")}</option>
            </select>
            <small>
              {entry?.notes ?? t("Any Streamable HTTP MCP endpoint; https is required.")}
            </small>
          </div>
        </div>
      </DialogSection>

      {custom ? (
        <DialogSection label={t("Endpoint")} note="required">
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
              <small>{t("prefixes every tool name")}</small>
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
              <small>{t("https, or http on loopback")}</small>
            </div>
          </div>
        </DialogSection>
      ) : null}

      <DialogSection label={t("Credential")} note="encrypted at rest">
        <div className="dlg-grid three">
          {custom ? (
            <>
              <div className="dlg-field">
                <label htmlFor="mcp-auth">{t("Auth")}</label>
                <select
                  id="mcp-auth"
                  className="dlg-input"
                  value={authType}
                  onChange={(e) => setAuthType(e.target.value)}
                >
                  <option value="bearer">{t("bearer — Authorization header")}</option>
                  <option value="header">{t("header — custom header")}</option>
                  <option value="none">{t("none — open server")}</option>
                </select>
              </div>
              <div className="dlg-field">
                <label htmlFor="mcp-header">{t("Header")}</label>
                <input
                  id="mcp-header"
                  className="dlg-input"
                  value={authHeader}
                  placeholder="X-API-Key"
                  onChange={(e) => setAuthHeader(e.target.value)}
                  disabled={authType !== "header"}
                />
                <small>{t("only for the header mode")}</small>
              </div>
            </>
          ) : null}
          <div className="dlg-field">
            <label htmlFor="mcp-token">{t("Token")}</label>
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
            <label htmlFor="mcp-allowlist">{t("Tool allowlist")}</label>
            <input
              id="mcp-allowlist"
              className="dlg-input"
              value={allowlist}
              placeholder="list_*, get_*"
              onChange={(e) => setAllowlist(e.target.value)}
              spellCheck={false}
            />
            <small>{t("blank exposes every tool")}</small>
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
  const { t } = useI18n();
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
      title={t("Rotate the token for {slug}", { slug: server.slug })}
      lede="The new token replaces the stored one immediately; the old value is not kept anywhere."
      onClose={onClose}
      onSubmit={(event) => {
        event.preventDefault();
        void rotate();
      }}
      summary={token.trim() ? t("Replaces the credential for {slug}.", { slug: server.slug }) : t("Paste the new token.")}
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
      <DialogSection label={t("New credential")} note="write-only">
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
              <strong>{t("Enable this server")}</strong>
              <small>it is currently {server.enabled ? t("enabled") : t("disabled")}</small>
            </span>
          </label>
        </div>
      </DialogSection>
    </Dialog>
  );
}

/** Add or edit a catalogue template. Stored in the database, seeded from the jar files. */
export function CatalogueDialog({
  entry,
  onClose,
  onSaved,
}: {
  entry: McpCatalogueEntry | null;
  onClose: () => void;
  onSaved: () => void | Promise<void>;
}) {
  const { t } = useI18n();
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
      title={creating ? t("New catalogue entry") : `Edit ${entry.slug}`}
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
            {busy ? "Saving…" : creating ? t("Add entry") : t("Save changes")}
          </button>
        </>
      }
    >
      <DialogSection label={t("Server")} note="required">
        <div className="dlg-grid three">
          {field("cat-slug", "Slug", slug, setSlug, "acme", "prefixes every tool name", true)}
          {field("cat-name", "Name", name, setName, "Acme tools", undefined, true)}
          {field("cat-url", "URL", url, setUrl, "https://mcp.example.com/mcp", "https, or http on loopback", true)}
        </div>
      </DialogSection>
      <DialogSection label={t("Auth")} note="how the stored token is sent">
        <div className="dlg-grid three">
          <div className="dlg-field">
            <label htmlFor="cat-transport">{t("Transport")}</label>
            <select
              id="cat-transport"
              className="dlg-input"
              value={transport}
              onChange={(e) => setTransport(e.target.value)}
            >
              <option value="streamable_http">streamable_http</option>
              <option value="sse">{t("sse — legacy, refused by the gateway")}</option>
            </select>
          </div>
          <div className="dlg-field">
            <label htmlFor="cat-auth">{t("Auth")}</label>
            <select
              id="cat-auth"
              className="dlg-input"
              value={auth}
              onChange={(e) => setAuth(e.target.value)}
            >
              <option value="bearer">{t("bearer — Authorization header")}</option>
              <option value="header">{t("header — custom header")}</option>
              <option value="none">{t("none — open server")}</option>
            </select>
          </div>
          {field("cat-header", "Header", authHeader, setAuthHeader, "X-API-Key", "only for the header mode")}
        </div>
      </DialogSection>
      <DialogSection label={t("Display")} note="optional">
        <div className="dlg-grid three">
          {field("cat-category", "Category", category, setCategory, "search")}
          {field("cat-docs", "Docs URL", docs, setDocs, "https://…")}
          {field("cat-token-label", "Token label", tokenLabel, setTokenLabel, "API key")}
          {field("cat-allowlist", "Default tool allowlist", allowlist, setAllowlist, "list_*", "blank exposes every tool")}
        </div>
        <div className="dlg-grid">
          <div className="dlg-field">
            <label htmlFor="cat-notes">{t("Notes")}</label>
            <input
              id="cat-notes"
              className="dlg-input"
              value={notes}
              placeholder={t("What the token should be scoped to")}
              onChange={(e) => setNotes(e.target.value)}
            />
          </div>
        </div>
      </DialogSection>
    </Dialog>
  );
}
