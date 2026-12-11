import { useEffect, useMemo, useState } from "react";
import { Pencil, Plus, Trash2 } from "lucide-react";
import { api, gatewayOrigin, send } from "../api";
import { useAsync } from "../useAsync";
import { capabilities } from "../capabilities";
import { Badge, Empty, Panel, SkeletonTable } from "../components/ui";
import { ErrorNote } from "../components/ErrorNote";
import { ConfirmDialog } from "../components/ConfirmDialog";
import { Dialog, DialogSection } from "../components/Dialog";
import { CatalogueDialog } from "./McpPage";
import { useI18n } from "../i18n";
import { useToast } from "../components/Toast";
import type { McpCatalogueEntry, McpServerRow } from "../types";

const PAGE_SIZE = 25;
const LIVE_DEBOUNCE_MS = 300;

/**
 * MCP configuration: the settings of servers already installed (endpoint, auth, allowlist,
 * timeouts), the database catalogue templates they were installed from, and how a client
 * connects. Day-to-day server listing lives on the MCP servers page.
 */
export function McpConfigurationPage() {
  const { t } = useI18n();
  const toast = useToast();
  const servers = useAsync(() => api<McpServerRow[]>("/admin/mcp/servers"), [], "admin:mcp:servers");
  const catalogue = useAsync(
    () => api<McpCatalogueEntry[]>("/admin/mcp/catalogue"),
    [],
    "admin:mcp:catalogue",
  );
  const caps = useAsync(capabilities, [], "admin:capabilities");
  const canWrite = caps.data?.can_write !== false;
  const readOnlyHint = canWrite ? undefined : t("This token is read-only");

  const [editing, setEditing] = useState<McpServerRow | null>(null);
  const [catalogueEdit, setCatalogueEdit] = useState<McpCatalogueEntry | "new" | null>(null);
  const [catalogueDelete, setCatalogueDelete] = useState<McpCatalogueEntry | null>(null);
    const [busy, setBusy] = useState(false);
  const [error, setError] = useState<unknown>(null);
  const [serverQuery, setServerQuery] = useState("");
  const [serverState, setServerState] = useState<"all" | "enabled" | "disabled">("all");
  const [catalogueQuery, setCatalogueQuery] = useState("");
  const [catalogueState, setCatalogueState] = useState<"all" | "installed" | "not-installed">("all");
  const [catalogueCategory, setCatalogueCategory] = useState("");
  const [cataloguePage, setCataloguePage] = useState(1);
  const [serverPage, setServerPage] = useState(1);
  const [announcedServerCount, setAnnouncedServerCount] = useState<number | null>(null);
  const [announcedCatalogueCount, setAnnouncedCatalogueCount] = useState<number | null>(null);

  async function reload() {
    servers.reload();
    catalogue.reload();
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

  const endpoint = `${gatewayOrigin.replace(/\/$/, "")}/mcp`;

  const serverRows = servers.data ?? [];
  const visibleServers = serverRows.filter((row) => {
    if (serverState === "enabled" && !row.enabled) return false;
    if (serverState === "disabled" && row.enabled) return false;
    const needle = serverQuery.trim().toLowerCase();
    return (
      !needle ||
      `${row.name} ${row.slug} ${row.category ?? ""} ${row.url} ${row.auth_type}`
        .toLowerCase()
        .includes(needle)
    );
  });
  const serversFiltered = serverQuery.trim() !== "" || serverState !== "all";

  const catalogueRows = catalogue.data ?? [];
  const catalogueCategories = useMemo(
    () =>
      [
        ...new Set(
          (catalogue.data ?? [])
            .map((entry) => entry.category)
            .filter((c): c is string => Boolean(c)),
        ),
      ].sort(),
    [catalogue.data],
  );
  // If the selected category's last entry was deleted, the filter resets to all
  // instead of stranding the select on a value with no matching option.
  const effectiveCatalogueCategory = catalogueCategories.includes(catalogueCategory)
    ? catalogueCategory
    : "";
  const visibleCatalogue = catalogueRows.filter((entry) => {
    if (catalogueState === "installed" && !entry.installed) return false;
    if (catalogueState === "not-installed" && entry.installed) return false;
    if (effectiveCatalogueCategory && entry.category !== effectiveCatalogueCategory) return false;
    const needle = catalogueQuery.trim().toLowerCase();
    return (
      !needle ||
      `${entry.name} ${entry.slug} ${entry.category ?? ""} ${entry.url} ${entry.auth_type}`
        .toLowerCase()
        .includes(needle)
    );
  });
  const catalogueFiltered =
    catalogueQuery.trim() !== "" || catalogueState !== "all" || effectiveCatalogueCategory !== "";

  const serverPageCount = Math.max(1, Math.ceil(visibleServers.length / PAGE_SIZE));
  const currentServerPage = Math.min(serverPage, serverPageCount);
  const pagedServers = visibleServers.slice(
    (currentServerPage - 1) * PAGE_SIZE,
    currentServerPage * PAGE_SIZE,
  );
  const cataloguePageCount = Math.max(1, Math.ceil(visibleCatalogue.length / PAGE_SIZE));
  const currentCataloguePage = Math.min(cataloguePage, cataloguePageCount);
  const pagedCatalogue = visibleCatalogue.slice(
    (currentCataloguePage - 1) * PAGE_SIZE,
    currentCataloguePage * PAGE_SIZE,
  );

  // If the selected category disappears from the data (e.g. its last entry was
  // deleted), clear the state itself — not just the derived filter — so a later
  // entry with the same category does not silently re-apply the old filter.
  useEffect(() => {
    if (catalogue.data && catalogueCategory && !catalogueCategories.includes(catalogueCategory)) {
      setCatalogueCategory("");
      setCataloguePage(1);
    }
  }, [catalogue.data, catalogueCategory, catalogueCategories]);

  // Keep raw page state in sync when the result set shrinks underneath it
  // (deleting the last row of the last page, disabling a filtered server):
  // the clamped display page must become the stored page, not a transient.
  useEffect(() => {
    if (serverPage > serverPageCount) setServerPage(serverPageCount);
  }, [serverPage, serverPageCount]);
  useEffect(() => {
    if (cataloguePage > cataloguePageCount) setCataloguePage(cataloguePageCount);
  }, [cataloguePage, cataloguePageCount]);

  // Debounced counts for the per-panel live regions, so typing in search does
  // not announce on every keystroke.
  useEffect(() => {
    const id = setTimeout(() => setAnnouncedServerCount(visibleServers.length), LIVE_DEBOUNCE_MS);
    return () => clearTimeout(id);
  }, [visibleServers.length]);
  useEffect(() => {
    const id = setTimeout(
      () => setAnnouncedCatalogueCount(visibleCatalogue.length),
      LIVE_DEBOUNCE_MS,
    );
    return () => clearTimeout(id);
  }, [visibleCatalogue.length]);

  return (
    <>
      <div className="page-head page-head-titled">
        <div className="page-head-titles">
          <h1>{t("MCP configuration")}</h1>
          <p className="page-sub">
            {t(
              "Settings for connected MCP servers and the catalogue they are installed from. The day-to-day list lives under MCP servers; usage charts under Analytics.",
            )}
          </p>
        </div>
      </div>

      {!canWrite ? (
        <p className="note" role="note">
          This token is read-only. Editing servers and catalogue entries is disabled.
        </p>
      ) : null}
      

      <Panel
        title={t("Installed servers")}
        hint={
          serversFiltered
            ? t("{count} shown", { count: visibleServers.length })
            : t("endpoint, auth and limits")
        }
      >
        {servers.loading && !servers.data ? (
          <SkeletonTable rows={3} columns={5} />
        ) : servers.error ? (
          <ErrorNote error={servers.error} />
        ) : (servers.data ?? []).length === 0 ? (
          <Empty>Nothing installed yet. Install a server from MCP servers first.</Empty>
        ) : (
          <>
            <div className="page-toolbar panel-toolbar">
              <label className="grow">
                {t("Search servers")}
                <input
                  id="mcp-config-server-search"
                  type="search"
                  value={serverQuery}
                  placeholder={t("Search servers…")}
                  onChange={(e) => {
                    setServerQuery(e.target.value);
                    setServerPage(1);
                  }}
                />
              </label>
              <div className="toolbar-field">
                <span id="mcp-config-server-state-label">{t("State")}</span>
                <div className="segmented chart-metric" role="group" aria-labelledby="mcp-config-server-state-label">
                  {(
                    [
                      ["all", t("All")],
                      ["enabled", t("Enabled")],
                      ["disabled", t("Disabled")],
                    ] as const
                  ).map(([id, label]) => (
                    <button
                      key={id}
                      type="button"
                      aria-pressed={serverState === id}
                      aria-label={id === "all" ? t("All installed servers") : id === "enabled" ? t("Enabled installed servers") : t("Disabled installed servers")}
                      className={serverState === id ? "on" : undefined}
                      onClick={() => {
                        setServerState(id);
                        setServerPage(1);
                      }}
                    >
                      {label}
                    </button>
                  ))}
                </div>
              </div>
            </div>
            <span className="visually-hidden" role="status" aria-live="polite">
              {announcedServerCount === null
                ? ""
                : announcedServerCount === 0
                  ? t("No servers match that filter.")
                  : t("{count} shown", { count: announcedServerCount })}
            </span>
            {visibleServers.length === 0 ? (
              <Empty>{t("No servers match that filter.")}</Empty>
            ) : (
          <table className="rc-table">
            <caption className="visually-hidden">{t("Installed servers")}</caption>
            <thead>
              <tr>
                <th scope="col">{t("Server")}</th>
                <th scope="col">{t("Endpoint")}</th>
                <th scope="col" className="page-col-mid">{t("Auth")}</th>
                <th scope="col" className="page-col-wide">{t("Tool")}</th>
                <th scope="col">{t("State")}</th>
                <th scope="col"><span className="visually-hidden">{t("Actions")}</span></th>
              </tr>
            </thead>
            <tbody>
              {pagedServers.map((row) => (
                <tr key={row.id}>
                  <td data-label={t("Server")}>
                    <div className="cell-stack">
                      <span>{row.name}</span>
                      <span className="muted mono">{row.slug}</span>
                    </div>
                  </td>
                  <td className="muted mono page-trunc" title={row.url} data-label={t("Endpoint")}>
                    {hostOf(row.url)}
                  </td>
                  <td className="muted page-col-mid" data-label={t("Auth")}>
                    <div className="cell-stack">
                      <span>
                        {row.auth_type}
                        {row.auth_header ? ` · ${row.auth_header}` : ""}
                      </span>
                      <span className="muted mono">{row.credential_hint ?? "no token"}</span>
                    </div>
                  </td>
                  <td className="muted mono page-col-wide" data-label={t("Tool")}>{row.tool_allowlist || "all"}</td>
                  <td data-label={t("State")}>
                    <Badge tone={row.enabled ? "good" : "warn"}>
                      {row.enabled ? t("enabled") : t("disabled")}
                    </Badge>
                  </td>
                  <td className="actions">
                    <button
                      type="button"
                      className="ghost"
                      aria-label={t("Edit installed server {name}", { name: row.name })}
                      onClick={() => setEditing(row)}
                      disabled={!canWrite}
                      title={readOnlyHint}
                    >
                      <Pencil size={13} aria-hidden="true" />
                      {t("Edit")}
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
            )}
            {serverPageCount > 1 ? (
              <div className="pager">
                <span className="muted">
                  {t("Page {page} of {pages} · {count} entries", {
                    page: currentServerPage,
                    pages: serverPageCount,
                    count: visibleServers.length,
                  })}
                </span>
                <button
                  type="button"
                  className="ghost"
                  aria-disabled={currentServerPage <= 1}
                  aria-label={t("Previous installed servers page")}
                  onClick={() => {
                    if (currentServerPage > 1) setServerPage(currentServerPage - 1);
                  }}
                >
                  {t("Previous")}
                </button>
                <button
                  type="button"
                  className="ghost"
                  aria-disabled={currentServerPage >= serverPageCount}
                  aria-label={t("Next installed servers page")}
                  onClick={() => {
                    if (currentServerPage < serverPageCount) setServerPage(currentServerPage + 1);
                  }}
                >
                  {t("Next")}
                </button>
              </div>
            ) : null}
          </>
        )}
      </Panel>

      <Panel
        title={t("Catalogue templates")}
        hint={
          catalogueFiltered
            ? t("{count} shown", { count: visibleCatalogue.length })
            : t("stored in the database")
        }
        actions={
          <button
            type="button"
            className="ghost"
            onClick={() => setCatalogueEdit("new")}
            disabled={!canWrite}
            title={readOnlyHint}
          >
            <Plus size={13} aria-hidden="true" />
            {t("Add entry")}
          </button>
        }
      >
        {catalogue.loading && !catalogue.data ? (
          <SkeletonTable rows={4} columns={4} />
        ) : catalogue.error ? (
          <ErrorNote error={catalogue.error} />
        ) : (catalogue.data ?? []).length === 0 ? (
          <Empty>No catalogue entries. Add one and it appears in the install dialog.</Empty>
        ) : (
          <>
            <div className="page-toolbar panel-toolbar">
              <label className="grow">
                {t("Search catalogue")}
                <input
                  id="mcp-config-catalogue-search"
                  type="search"
                  value={catalogueQuery}
                  placeholder={t("Search catalogue…")}
                  onChange={(e) => {
                    setCatalogueQuery(e.target.value);
                    setCataloguePage(1);
                  }}
                />
              </label>
              <label>
                {t("Category")}
                <select
                  id="mcp-config-catalogue-category"
                  value={effectiveCatalogueCategory}
                  aria-label={t("Filter catalogue templates by category")}
                  onChange={(e) => {
                    setCatalogueCategory(e.target.value);
                    setCataloguePage(1);
                  }}
                >
                  <option value="">{t("All categories")}</option>
                  {catalogueCategories.map((category) => (
                    <option key={category} value={category}>
                      {category}
                    </option>
                  ))}
                </select>
              </label>
              <div className="toolbar-field">
                <span id="mcp-config-catalogue-state-label">{t("State")}</span>
                <div className="segmented chart-metric" role="group" aria-labelledby="mcp-config-catalogue-state-label">
                  {(
                    [
                      ["all", t("All")],
                      ["installed", t("Installed")],
                      ["not-installed", t("Not installed")],
                    ] as const
                  ).map(([id, label]) => (
                    <button
                      key={id}
                      type="button"
                      aria-pressed={catalogueState === id}
                      aria-label={id === "all" ? t("All catalogue templates") : id === "installed" ? t("Installed catalogue templates") : t("Not installed catalogue templates")}
                      className={catalogueState === id ? "on" : undefined}
                      onClick={() => {
                        setCatalogueState(id);
                        setCataloguePage(1);
                      }}
                    >
                      {label}
                    </button>
                  ))}
                </div>
              </div>
            </div>
            <span className="visually-hidden" role="status" aria-live="polite">
              {announcedCatalogueCount === null
                ? ""
                : announcedCatalogueCount === 0
                  ? t("No catalogue entries match that filter.")
                  : t("{count} shown", { count: announcedCatalogueCount })}
            </span>
            {visibleCatalogue.length === 0 ? (
              <Empty>{t("No catalogue entries match that filter.")}</Empty>
            ) : (
          <table className="rc-table">
            <caption className="visually-hidden">{t("Catalogue templates")}</caption>
            <thead>
              <tr>
                <th scope="col">{t("Name")}</th>
                <th scope="col">{t("Endpoint")}</th>
                <th scope="col" className="page-col-mid">{t("Auth")}</th>
                <th scope="col">{t("Installed")}</th>
                <th scope="col"><span className="visually-hidden">{t("Actions")}</span></th>
              </tr>
            </thead>
            <tbody>
              {pagedCatalogue.map((entry) => (
                <tr key={entry.slug}>
                  <td data-label={t("Name")}>
                    <div className="cell-stack">
                      <span>{entry.name}</span>
                      <span className="muted mono">{entry.slug}</span>
                    </div>
                  </td>
                  <td className="muted mono page-trunc" title={entry.url} data-label={t("Endpoint")}>
                    {hostOf(entry.url)}
                  </td>
                  <td className="muted page-col-mid" data-label={t("Auth")}>
                    {entry.auth_type}
                    {entry.auth_header ? ` · ${entry.auth_header}` : ""}
                  </td>
                  <td data-label={t("Installed")}>
                    {entry.installed ? (
                      <Badge tone="good">{t("installed")}</Badge>
                    ) : (
                      <Badge tone="warn">{t("not installed")}</Badge>
                    )}
                  </td>
                  <td className="actions">
                    <button
                      type="button"
                      className="ghost"
                      aria-label={t("Edit catalogue template {name}", { name: entry.name })}
                      onClick={() => setCatalogueEdit(entry)}
                      disabled={!canWrite}
                      title={readOnlyHint}
                    >
                      <Pencil size={13} aria-hidden="true" />
                      {t("Edit")}
                    </button>
                    <button
                      type="button"
                      className="danger"
                      aria-label={t("Delete catalogue template {name}", { name: entry.name })}
                      onClick={() => {
                        setError(null);
                        setCatalogueDelete(entry);
                      }}
                      disabled={!canWrite}
                      title={readOnlyHint}
                    >
                      <Trash2 size={13} aria-hidden="true" />
                      {t("Delete")}
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
            )}
            {cataloguePageCount > 1 ? (
              <div className="pager">
                <span className="muted">
                  {t("Page {page} of {pages} · {count} entries", {
                    page: currentCataloguePage,
                    pages: cataloguePageCount,
                    count: visibleCatalogue.length,
                  })}
                </span>
                <button
                  type="button"
                  className="ghost"
                  aria-disabled={currentCataloguePage <= 1}
                  aria-label={t("Previous catalogue templates page")}
                  onClick={() => {
                    if (currentCataloguePage > 1) setCataloguePage(currentCataloguePage - 1);
                  }}
                >
                  {t("Previous")}
                </button>
                <button
                  type="button"
                  className="ghost"
                  aria-disabled={currentCataloguePage >= cataloguePageCount}
                  aria-label={t("Next catalogue templates page")}
                  onClick={() => {
                    if (currentCataloguePage < cataloguePageCount)
                      setCataloguePage(currentCataloguePage + 1);
                  }}
                >
                  {t("Next")}
                </button>
              </div>
            ) : null}
          </>
        )}
      </Panel>

      <Panel title={t("Client setup")} hint={t("one endpoint for every client")}>
        <div style={{ padding: "12px 16px", display: "grid", gap: 10 }}>
          <p className="muted" style={{ margin: 0 }}>
            {t("Clients authenticate with their own")}{" "}
            <span className="mono">sk-gw-…</span> {t("key; the vendor credential never leaves the gateway. Restrict a key with")}{" "}
            <span className="mono">allowed_mcp_servers</span> {t("and")}{" "}
            <span className="mono">allowed_mcp_tools</span> {t("on the client key.")}
          </p>
          <pre className="mono" style={{ margin: 0, whiteSpace: "pre-wrap", fontSize: 12 }}>
            {`claude mcp add --transport http path ${endpoint} \\
  --header "Authorization: Bearer sk-gw-..."`}
          </pre>
          <pre className="mono" style={{ margin: 0, whiteSpace: "pre-wrap", fontSize: 12 }}>
            {JSON.stringify(
              {
                mcp: {
                  path: {
                    type: "remote",
                    url: endpoint,
                    headers: { Authorization: "Bearer sk-gw-..." },
                  },
                },
              },
              null,
              2,
            )}
          </pre>
          <p className="muted" style={{ margin: 0 }}>
            {t("On /mcp tools arrive namespaced as slug__tool; on /mcp/{slug} a single server keeps its own tool names.")}
          </p>
        </div>
      </Panel>

      {editing ? (
        <EditServerDialog
          server={editing}
          onClose={() => setEditing(null)}
          onSaved={async () => {
            setEditing(null);
            toast.success(t("Updated {name}.", { name: editing.slug }));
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
    </>
  );
}

function hostOf(url: string): string {
  try {
    return new URL(url).host;
  } catch {
    return url;
  }
}

function EditServerDialog({
  server,
  onClose,
  onSaved,
}: {
  server: McpServerRow;
  onClose: () => void;
  onSaved: () => void | Promise<void>;
}) {
  const { t } = useI18n();
  const [name, setName] = useState(server.name);
  const [url, setUrl] = useState(server.url);
  const [transport, setTransport] = useState(server.transport);
  const [authType, setAuthType] = useState(server.auth_type);
  const [authHeader, setAuthHeader] = useState(server.auth_header ?? "");
  const [allowlist, setAllowlist] = useState(server.tool_allowlist ?? "");
  const [maxBytes, setMaxBytes] = useState(server.max_response_bytes ? String(server.max_response_bytes) : "");
  const [timeoutMs, setTimeoutMs] = useState(server.timeout_ms ? String(server.timeout_ms) : "");
  const [enabled, setEnabled] = useState(server.enabled);
  const [token, setToken] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<unknown>(null);

  const ready = Boolean(name.trim() && url.trim());

  async function save() {
    setBusy(true);
    setError(null);
    try {
      const payload: Record<string, unknown> = {
        name: name.trim(),
        url: url.trim(),
        transport,
        auth_type: authType,
        auth_header: authHeader.trim() || "",
        tool_allowlist: allowlist.trim() || "",
        max_response_bytes: maxBytes.trim() ? Number(maxBytes) : null,
        timeout_ms: timeoutMs.trim() ? Number(timeoutMs) : null,
        enabled,
      };
      if (token.trim()) {
        payload.token = token.trim();
      }
      await send("PATCH", `/admin/mcp/servers/${server.id}`, payload);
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
  ) => (
    <div className="dlg-field">
      <label htmlFor={id}>{label}</label>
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
      title={t("Edit {name}", { name: server.slug })}
      lede="Changes apply to the next call. The stored credential is write-only; leave the token blank to keep it."
      onClose={onClose}
      onSubmit={(event) => {
        event.preventDefault();
        void save();
      }}
      summary={ready ? `${server.slug} → ${url.trim()}` : "A name and URL are required."}
      summaryDim={!ready}
      error={error}
      actions={
        <>
          <button type="button" className="dlg-secondary" onClick={onClose}>
            Cancel
          </button>
          <button type="submit" className="dlg-primary" disabled={busy || !ready}>
            {busy ? "Saving…" : t("Save changes")}
          </button>
        </>
      }
    >
      <DialogSection label={t("Endpoint")} note="required">
        <div className="dlg-grid three">
          {field("srv-name", "Name", name, setName, "GitHub")}
          {field("srv-url", "URL", url, setUrl, "https://…", "https, or http on loopback")}
          <div className="dlg-field">
            <label htmlFor="srv-transport">{t("Transport")}</label>
            <select
              id="srv-transport"
              className="dlg-input"
              value={transport}
              onChange={(e) => setTransport(e.target.value)}
            >
              <option value="streamable_http">streamable_http</option>
              <option value="sse">{t("sse — legacy, refused by the gateway")}</option>
            </select>
          </div>
        </div>
      </DialogSection>
      <DialogSection label={t("Auth and limits")} note="write-only credential">
        <div className="dlg-grid three">
          <div className="dlg-field">
            <label htmlFor="srv-auth">{t("Auth")}</label>
            <select
              id="srv-auth"
              className="dlg-input"
              value={authType}
              onChange={(e) => setAuthType(e.target.value)}
            >
              <option value="bearer">{t("bearer — Authorization header")}</option>
              <option value="header">{t("header — custom header")}</option>
              <option value="none">{t("none — open server")}</option>
            </select>
          </div>
          {field("srv-header", "Header", authHeader, setAuthHeader, "X-API-Key")}
          {field("srv-token", "New token", token, setToken, server.credential_hint ?? "paste to replace", "blank keeps the stored secret")}
          {field("srv-allowlist", "Tool allowlist", allowlist, setAllowlist, "list_*", "blank exposes every tool")}
          {field("srv-maxbytes", "Max response", maxBytes, setMaxBytes, "4194304", "bytes per call")}
          {field("srv-timeout", "Timeout", timeoutMs, setTimeoutMs, "20000", "milliseconds per call")}
        </div>
        <div className="dlg-grid">
          <label className="dlg-tile">
            <input type="checkbox" checked={enabled} onChange={(e) => setEnabled(e.target.checked)} />
            <span>
              <strong>{t("Enabled")}</strong>
              <small>disabled servers are hidden from every client</small>
            </span>
          </label>
        </div>
      </DialogSection>
    </Dialog>
  );
}
